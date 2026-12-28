# Runbooks

One runbook per alert in the [SLO document](slo.md). Each lists how to confirm the problem, what to do, and how to
check that it is fixed. Commands run from `apps/api` with the service's environment, unless stated; on the local stack
that is `docker compose -f infra/compose/docker-compose.yml exec api <command>`, run at the root of the repository. No step prints a
token, a password, a PAN, a phone number, a name or a date of birth. The logger redacts those fields, and none of the
commands below select them.

- **Related documents:** [Failure-mode analysis](../architecture/failure-mode-analysis.md),
  [Observability strategy](../architecture/observability-strategy.md), [ADR-0021](../adr/0021-store-outages-return-503.md),
  [ADR-0020](../adr/0020-outbox-relay-to-redis-streams-until-kafka.md), [ADR-0019](../adr/0019-scorecard-served-in-node-from-exported-json.md).
- **Requirements:** NFR-REL-01, NFR-REL-03, FR-AUD-02, FR-ML-03.

## API 5xx or 503 burst

1. Confirm: `GET /readyz` lists each store as `ok` or `down`. The 503 responses carry `Retry-After: 5` when a store is
   unreachable (ADR-0021). A 500 is a bug, not an outage.
2. PostgreSQL down: restore the database. The API reconnects without a restart (tested by
   `tests/resilience/postgres-restart.test.js`). Clients retry state-changing calls with the same `Idempotency-Key`, so
   no change is applied twice.
3. Redis down: login, refresh and registration return 503 (fail closed). Other routes keep working without rate
   limits and log `rate limit skipped: redis unavailable`; a refused request logs `request refused: redis unavailable`.
   Restore Redis; nothing needs repair afterwards.
4. MongoDB down: document upload and download answer 503; everything else works, also in a process that starts meanwhile
   (it logs `mongo connection error: trying again`). Restore MongoDB; no restart is needed.
5. `Too many downloads are in progress` (or uploads): the process already holds `DOWNLOAD_CONCURRENCY` (or
   `UPLOAD_CONCURRENCY`) documents of up to 20 MB in memory. Add API processes, or raise the limit if the memory allows it.
6. During an outage `/metrics` still answers. The metrics read from the store that is down have no value, neither 0 nor the
   last one, and the log says `metric not read`.
7. Check: the 5xx rate returns to its baseline and `/readyz` is all `ok`.

## Outbox lag or dead letters

An event passes two stages, each with its own age: PostgreSQL to Redis (the relay), then Redis to a case (the consumer).

1. Confirm: `credx_outbox_oldest_unpublished_age_seconds` above 60 or `credx_outbox_pending_events` growing (the relay
   is behind), or `credx_stream_oldest_unprocessed_age_seconds` above 60 (the consumer is behind: submitted
   applications wait for their case).
2. Check the worker: the container health check reads `/tmp/worker-heartbeat`, written after each relay pass. A
   stale heartbeat means the relay loop stopped: restart the worker. Leases expire after 30 s, so another relay
   republishes anything that was in flight (at-least-once delivery; consumers deduplicate on event id).
3. Check the sink (Redis Streams, ADR-0020): if Redis is down, or refuses
   every write (out of memory, loading), events stay in the outbox, spend no attempt and drain when it returns.
4. Outbox dead letters, `credx_outbox_dead_letters_waiting` above 0 (publishing an event failed 8 times). Later events of the same aggregate are parked behind a dead letter and
   stay unpublished (the age gauge keeps rising) until it is replayed, which keeps their order (ADR-0020). Find the organizations, as the database administrator:
   `SELECT organization_id, count(*), max(last_error) FROM outbox_dead_letters WHERE replayed_at IS NULL GROUP BY 1;`
   Then list one organization's with a dry run, and replay:
   `node scripts/outbox-replay.js --org <organization id>`, then the same with `--execute` once the cause is fixed.
5. Stream dead letters, `credx_stream_dead_letters_waiting` above 0 (the consumer could not handle an entry). The worker
   log line `event will be retried` has the error's code, and `event moved to the dead-letter stream` the reason. Fix the
   cause, then `node scripts/stream-dlq-replay.js --stream events:credx.loan-applications.v1` (dry run) and the same with `--execute`. An event a group already
   handled is not handled again.
6. Redis restarted or came back empty: nothing to do. The worker notices another Redis run, logs `redis restarted or lost
   data: unprocessed events requeued` with the count, and publishes again every event of the last seven days that no
   consumer handled.
7. Check: both ages fall below 60 s, and the pending count drains.

## Requests wait for a database connection

`credx_db_pool_acquire_seconds` measures how long a query waited for one of the process's 10 connections. A rising wait
means requests hold their connections longer, or more of them arrive than PostgreSQL answers.

1. Confirm: `histogram_quantile(0.95, sum by (le) (rate(credx_db_pool_acquire_seconds_bucket[5m])))` above 0.1 s. After
   8 s without a connection a request ends with 503 and counts as `credx_db_timeouts_total{kind="pool"}`.
2. Find what holds the connections, as the database administrator:
   `SELECT pid, usename, state, wait_event_type, now() - xact_start AS open, left(query, 80) FROM pg_stat_activity WHERE xact_start IS NOT NULL ORDER BY xact_start;`
   A session waiting on `Lock` points to the next runbook. Many short transactions mean plain load.
3. Plain load: add an API process, up to two for one PostgreSQL server; a third gave little
   ([Capacity note](capacity.md)). A larger pool per process moves the wait into PostgreSQL.
4. Check: the wait falls below 0.1 s, and `kind="pool"` stops rising.

## Database work ended by a time limit

`credx_db_timeouts_total` counts, by `kind`, the work a limit ended. The client got 503 with `Retry-After` and the
transaction was rolled back, so nothing needs repair (ADR-0022). The metric covers the API; the worker logs its failed
passes with the error's code.

| Kind | What it means | What to do |
|---|---|---|
| `statement` | One statement ran longer than 10 s | Find it in the PostgreSQL log (`canceling statement due to statement timeout`) and look at its plan with `EXPLAIN` |
| `lock` | A row lock was held longer than 5 s | Find the holder with the query below. A single slow holder clears by itself; a session of an operator's tool must be ended |
| `deadlock` | Two transactions waited for each other and PostgreSQL ended one | A bug in the lock order: the PostgreSQL log names both statements. Report it |
| `idle_transaction` | A transaction did nothing for 20 s | A process that hangs between statements: restart it and look at its event-loop lag (`nodejs_eventloop_lag_p99_seconds`) |
| `pool` | No free connection within 8 s | [Requests wait for a database connection](#requests-wait-for-a-database-connection) |
| `connect` | PostgreSQL did not accept a connection in time | [API 5xx or 503 burst](#api-5xx-or-503-burst), step 2 |

Who blocks whom, as the database administrator:
`SELECT pid, pg_blocking_pids(pid) AS blocked_by, now() - query_start AS waiting, left(query, 80) FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;`
End a session only when you know what it is: `SELECT pg_terminate_backend(<pid>);`.

Check: the counter of that kind stops rising.

## Audit chain verification fails

This alert pages immediately: a broken chain means audit events were changed or deleted.
`credx_audit_checks_failed_total` rises when a check through the API (`GET /api/v1/audit-events/verify`) finds a broken
chain. The script below checks every organization and has no metric: whatever runs it must alert on exit code 1.

1. Confirm and locate: `node scripts/verify-audit.js` (all organizations) or `--org <organization id>`. The output
   prints `BROKEN at seq <n>` for each broken organization and exits 1.
2. Do not repair the chain in place. Preserve the database state (snapshot) and treat it as a security incident
   ([Security architecture](../architecture/11-security-architecture.md)). The application role cannot UPDATE or
   DELETE audit rows, so a break points to database-owner access or restore errors.
3. Check: after restoring from a known-good backup, verification passes for every organization.

## Model integrity refused or a bad model is serving

1. Confirm: the start-up log has `model registry refused`, and scores carry flag `MODEL_INTEGRITY`. If a model
   serves but behaves badly, reviewers report odd scores or the drift alert fires.
2. Show the registry: `node scripts/models.js status`.
3. Roll back to the previous version. Do a dry run first: `node scripts/models.js rollback`, then
   `node scripts/models.js rollback --execute`, then restart the API. The command refuses any registry whose active
   version is not APPROVED or whose files do not match their SHA-256, and it refuses when `status`
   shows `previous none`: then the registry is changed by a reviewed commit instead.
4. For a hash mismatch, restore `apps/api/models/` from git. Never edit a hash to match a changed file.
5. Check: scores carry no `MODEL_INTEGRITY` flag, and `model.version` is the expected one.

## Model drift alert

1. Confirm: `credx_model_feature_psi` above 0.25 for a feature, or `GET /api/v1/models/drift` shows `alert` for the
   organization. Below 100 scored applications the level is always `normal` and the gauge has no value: so few move the PSI
   by chance alone.
2. Create a review task for the RISK_MANAGER. Retraining is never automatic (FR-ML-03).
3. Compare the shadow model's drift with the active one. A shadow model that is stable where the active one drifts is
   a candidate, and it still needs approval (model card, ADR-0009).
4. Check: after any retrain and approval, PSI is back below 0.1 on new scores.

## Master-key rotation

Planned rotation of `FIELD_ENCRYPTION_MASTER_KEY` (NFR-SEC-08), or an emergency one after a suspected leak. The tenant
data keys (DEKs) do not change. Only their wrapping changes, so no PII ciphertext and no blind index needs
re-encrypting. The blind-index key (`BLIND_INDEX_MASTER_KEY`) is not part of this procedure.

1. Generate a new 32-byte key and a new key id. Keep the old pair.
2. Deploy every API and worker process with the **new** key as `FIELD_ENCRYPTION_MASTER_KEY` and `_ID`, and the
   **old** one as `FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY` and `_ID`. New tenants are wrapped with the new key, and
   existing ones still open with the old key. A process refuses to start with only one of the previous pair set, or
   with equal ids.
3. Dry run with the same environment: `node scripts/rotate-master-key.js` lists every organization still wrapped with
   another key. Opening each one first proves the old key is configured.
4. Optionally canary one organization: `node scripts/rotate-master-key.js --org <organization id> --execute`. Then
   check a PII read for it (`GET /api/v1/borrowers/{id}?unmask=true` as a `pii:read` user).
5. Run `node scripts/rotate-master-key.js --execute`. Each organization is re-wrapped in its own transaction under a
   row lock, and the new wrap is opened and compared before it is written. A rerun skips the ones already done.
6. Check: the dry run reports 0 data keys to re-wrap.
7. Remove the previous-key variables and redeploy. Destroy the old key under the secret store's procedure.

If step 5 stops with `No master key with id … is configured`, the previous key is missing. Earlier organizations are
already done; fix the configuration and rerun. Tested by `apps/api/tests/security/key-rotation.test.js`.

## A user forgot the password

CredX sends no emails. The login page tells the user to ask the people who run CredX for their organization. An
organization's admin cannot reset a password: the user may belong to other organizations too. Whoever follows this
runbook can take over the user's account, so step 1 is the control that matters.

1. Check who is asking. Every point must hold; otherwise stop and create nothing.
   - The request has a ticket, and it names the user's email and organization.
   - You call back on a number you already had before this request (contract, earlier ticket, the lender's switchboard).
     Never use a number, address or link that came with the request.
   - An owner or admin of the organization, reached in the same way and not the person asking, confirms who it is and that
     they still work there. If the only owner is locked out, use the signatory of the contract.
   - Urgency, a changed number or a request to skip a step is a reason to stop.
   - Never ask for the old password, and never accept one.
2. Create the link, in a terminal of your own. Never run it as a scheduled or logged job: the link is printed. It needs the
   owner role's credentials, which the API container does not have, so on the local stack the `migrate` service runs it:
   `docker compose -f infra/compose/docker-compose.yml run --rm --no-deps migrate node scripts/password-reset-link.js --email <user's email> --operator "<your name>" --reason "<ticket>"`
   Exit code 2 means that nothing was created, and says why. A user who has no active membership gets no link:
   reactivate the member first if that is right. Write no personal data other than the ticket number into the reason.
3. Give the link to the user while you are still on that call, or through a channel both of you checked in it. It works
   once, for 30 minutes. A new link ends the earlier one. Then clear the terminal.
4. Check: the user logs in with the new password. All their earlier sessions have ended, and the lockout is cleared.
5. A link went to the wrong person: create a new one at once, which ends it, and keep the new one to yourself. If it was
   already used, treat it as a security incident: create a link for the real user, then read what the account did in the
   audit trail of each organization.

Who created links, as the database administrator (no token is stored, only its hash):
`SELECT created_at, created_by, reason, user_id, used_at, revoked_at FROM password_reset_tokens ORDER BY created_at DESC LIMIT 20;`

## Add the worker database role

The worker (outbox relay, submission consumer, retention jobs) connects as its own role, `credx_worker`, with only the
access those jobs need; the relay and retention functions are not executable by the API role `credx_app` (finish run,
task 7). A new local or CI database gets the role from `infra/compose/postgres/init.sql`. An existing database needs
it before migration `20261227000004_worker_role.js` runs; that migration refuses to run without it, so a deploy that
skipped this stops at the migration step, before any process changes.

1. As a role that may create roles (the cluster administrator, not `credx_migrator`), with a password from the secret
   store: `CREATE ROLE credx_worker LOGIN PASSWORD '<from the secret store>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;`
   The migration refuses a role with SUPERUSER or BYPASSRLS: row-level security must apply to the worker.
2. In the application database: `GRANT USAGE ON SCHEMA public TO credx_worker;`
3. Set `WORKER_DATABASE_URL` (the new role's connection string) for the worker only; the API never gets it. The worker
   refuses to start without it.
4. Run the migrations (`node scripts/migrate.js`): `20261227000004` grants the worker its table and function
   privileges and revokes the relay and retention functions from `credx_app`.
5. Deploy the worker, then the API. Between step 4 and the new worker, the old worker (still the API role) is refused
   the relay and retention functions: its passes fail and are logged, events wait in the outbox and are published once
   the new worker runs. Nothing is lost; deploy the new worker right after the migration to keep the gap short.
   Then Check: the worker heartbeat is fresh, `credx_outbox_pending_events` drains, and
   `apps/api/tests/security/database-roles.test.js` describes what each role may and may not do.

To go back, right after this deployment only: `node scripts/migrate.js rollback` undoes the latest batch, which is this one
only while no later migration has run. The functions return to `credx_app`, and the previous worker release can run with
`DATABASE_URL` again. After a later migration, fix forward instead.
