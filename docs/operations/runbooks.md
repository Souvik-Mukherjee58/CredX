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
4. Dead letters (an event failed 8 times): list them for one organization with a dry run, then replay:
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
