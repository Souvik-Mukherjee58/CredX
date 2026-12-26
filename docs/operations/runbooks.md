# Runbooks

One runbook per alert in the [SLO document](slo.md). Each lists how to confirm the problem, what to do, and how to
check that it is fixed. Commands run from `apps/api` with the service's environment, unless stated. No step prints a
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
   limits and log `rate limit skipped: redis unavailable`. Restore Redis; nothing needs repair afterwards.
4. MongoDB down: document upload and download fail; everything else works. Restore MongoDB.
5. Check: the 5xx rate returns to its baseline and `/readyz` is all `ok`.

## Outbox lag or dead letters

1. Confirm: `credx_outbox_oldest_unpublished_age_seconds` above 60, or `credx_outbox_pending_events` growing.
2. Check the worker: the container health check reads `/tmp/worker-heartbeat`, written after each relay pass. A
   stale heartbeat means the relay loop stopped: restart the worker. Leases expire after 30 s, so another relay
   republishes anything that was in flight (at-least-once delivery; consumers deduplicate on event id).
3. Check the sink (Redis Streams, ADR-0020): if Redis is down, events stay in the outbox and drain when it returns.
4. Dead letters (an event failed 8 times). Later events of the same aggregate are parked behind a dead letter and
   stay unpublished (the age gauge keeps rising) until it is replayed, which keeps their order (ADR-0020): list them for one organization with a dry run, then replay:
   `node scripts/outbox-replay.js --org <organization id>`, then the same with `--execute` once the cause is fixed.
5. Check: the age gauge falls below 60 s and the pending count drains.

## Audit chain verification fails

This alert pages immediately: a broken chain means audit events were changed or deleted.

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
   version is not APPROVED or whose files do not match their SHA-256.
4. For a hash mismatch, restore `apps/api/models/` from git. Never edit a hash to match a changed file.
5. Check: scores carry no `MODEL_INTEGRITY` flag, and `model.version` is the expected one.

## Model drift alert

1. Confirm: `credx_model_feature_psi` above 0.25 for a feature, or `GET /api/v1/models/drift` shows `alert` for the
   organization.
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

To go back, roll back that one batch (`node scripts/migrate.js rollback`): the functions return to `credx_app`, and the
previous worker release can run with `DATABASE_URL` again.
