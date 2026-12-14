# Failure-mode analysis

This document lists how each CredX component can fail, what users see, how the failure is detected, mitigated and recovered, and how severe it is.

- **Source:** derived from blueprint sections 5 and 14 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:**
  - [05 System architecture](05-system-architecture.md): every component appears below.
  - [Observability strategy](observability-strategy.md), [Data processing architecture](data-processing-architecture.md), [10 Event architecture](10-event-architecture.md), [12 Deployment architecture](12-deployment-architecture.md).
- **ADRs:** [ADR-0004](../adr/0004-postgres-system-of-record-mongo-payloads.md), [ADR-0006](../adr/0006-python-intelligence-service-over-http.md), [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md).
- **Requirements:** NFR-REL-01 to NFR-REL-03, NFR-DR-01.

**Severity** uses the gate classes in [Engineering gates](../roadmap/engineering-gates.md): S0 critical, S1 high, S2 medium, S3 low. It describes the impact if the mitigation did not exist or failed.

**Rate limits when Redis is down:** auth routes **fail closed** (they return 503, because uncontrolled credential guessing is worse than a short login outage). All other routes **fail open** with an alert (availability over limiting). This applies to every row below.

| Component | Failure mode | Effect on users | Detection | Mitigation | Recovery | Severity | Level |
|---|---|---|---|---|---|---|---|
| Web app | nginx pods down or the bundle fails to load | Staff cannot open the UI; the API is unaffected | Readiness probe; uptime probe; error rate on static paths | 2 or more replicas; PodDisruptionBudget | Kubernetes restarts pods; redeploy the previous SHA | S1 | SDE-1 |
| Ingress | Ingress controller down or misrouted | Nothing reachable from outside | External uptime probe | Redundant controller replicas (OD-16 add-on) | Restore controller; reapply manifests | S1 | Staging |
| Ingress | TLS certificate expiry | Browsers refuse connections; the LMS fails TLS | Certificate expiry alert 21 days ahead (target) | Automated renewal (OD-16) | Renew and reload | S1 | Staging |
| API process | Pod crash or out of memory | In-flight requests fail with 5xx; clients retry idempotent calls | Liveness probe, restart count, 5xx rate | Multiple replicas; memory limits; Idempotency-Key on state-changing POSTs | Kubernetes restarts the pod; requests replayed safely | S2 | SDE-1 |
| PostgreSQL | Unavailable | All reads and writes fail with 503 from `/readyz` and 500 on requests; no partial writes | `/readyz`; pool errors; alerts | Transactions keep data consistent; no fallback to another store | Restore service; jobs retry; clients retry | S0 | SDE-1 |
| PostgreSQL | Failover to a replica | Seconds of errors; in-flight transactions roll back | Pool errors; failover event | Connection retry with backoff; idempotent clients | Pool reconnects; rolled-back work retried | S1 | Staff |
| PostgreSQL | Migration failure during deploy | Rollout stops; the previous version keeps serving | Migration Job fails; deploy halts | Expand-and-contract migrations; migration tests in CI | Fix forward, or restore the schema state the old code needs; never a down migration in production | S1 | SDE-1 |
| PostgreSQL | Accidental bulk deletion (operator error or bug) | Data missing for a tenant | Row-count anomaly alerts; user reports; audit gaps | Soft deletes for business entities; append-only tables reject DELETE; least-privilege operator access | Point-in-time restore into staging, then a targeted copy back (Staff restore procedure) | S0 | Staff |
| MongoDB | Unavailable | Uploads and document downloads fail; extraction results cannot be stored; other features work | `/readyz`; driver errors | Postgres-first design keeps decisions working; jobs retry | Restore service; jobs retry; sweeper cleans orphans | S1 | SDE-1 |
| MongoDB | GridFS storage full | Uploads fail with 500; processing fails to store extractions | Disk-usage alert at 80% (target) | Retention purge; capacity planning (Staff); size limits per file | Expand storage; purge per retention; retry jobs | S1 | SDE-2 |
| MongoDB | Payload missing or hash mismatch | Dossier shows an integrity error for that payload | Hash check on read; alert | Payload-first writes; no silent use of mismatched data | Reprocess the document; investigate | S1 | SDE-2 |
| Redis | Unavailable | Auth routes return 503 (fail closed); other routes work without rate limits (fail open, alert); permission cache misses go to Postgres; jobs cannot be enqueued or run | Client errors; `/readyz`; alert | AOF persistence; Postgres holds the source state of every job | Restore Redis; the stuck-job sweep re-enqueues from Postgres status | S1 | SDE-1 |
| Worker process | Crash mid-job | Job delayed by the stall timeout (about 30 s); no duplicate effects | Stalled-job events; restart count | Guarded updates; unique keys; payload-first writes | Job retried by another worker | S2 | SDE-2 |
| Worker process | Stalled or stuck jobs (lock lost, hung call) | Processing slower; documents stay QUEUED or PROCESSING | Oldest-job-age alert; stuck-document sweep | Processor timeouts with AbortController; stall detection | Retry; after max attempts, FAILED, failed-jobs queue and user notification | S2 | SDE-2 |
| Worker process | Noisy tenant floods a queue | Other tenants' jobs wait | Per-tenant guard delay metric; queue age | Per-tenant concurrency guard; rate limits | Guard spreads work; operators can pause a tenant's jobs | S2 | SDE-2 |
| Intelligence service | Down | Statements cannot be processed (jobs retry, then FAILED); assessments complete as POLICY_ONLY and are flagged | Health checks; circuit-breaker state; POLICY_ONLY count | Retries; circuit breaker; degraded mode (ADR-0006) | Restore the service; reprocess FAILED documents; re-run flagged assessments if wanted | S1 | SDE-2 |
| Intelligence service | Slow (latency above timeout) | Same as down, for affected calls | Latency metric; timeouts | Timeouts (extract 60 s, classify 10 s, score 2 s) | Scale out (HPA); investigate | S2 | SDE-2 |
| Intelligence service | Bad model version deployed (wrong or harmful behaviour) | Distorted PD and reason codes | Drift and score-distribution alerts; reviewer reports; champion-challenger checks | Approval workflow; hash-verified artifacts; humans decide (ADR-0009) | Retire the version and switch serving back; re-run affected assessments | S1 | SDE-3 |
| Intelligence service | Feature drift in production data | Model quality degrades silently | Daily PSI; PSI above 0.25 alert | Review task; no automatic retraining | Retrain and validate through the lifecycle | S2 | SDE-3 |
| Kafka | Unavailable | No user impact on requests; downstream read models, notifications and batch rescoring are delayed | Outbox age alert; producer errors | Transactional outbox accumulates rows (ADR-0008) | Relay drains the outbox in order when Kafka returns | S2 | SDE-3 |
| Kafka | Consumer lag | Reports, notifications and scores arrive late | Consumer lag metric | Scale consumers up to the partition count | Lag drains; investigate slow consumers | S3 | SDE-3 |
| Kafka | Poison message | One message not processed; the partition continues | DLQ count alert | Schema validation; DLQ after retries | Fix the cause; re-drive from the DLQ (idempotent) | S2 | SDE-3 |
| LMS integration | Duplicate or out-of-order events | None visible: duplicates ignored, DPD recomputed | Duplicate counter; reconciliation alert for invalid transitions | Idempotency on external_event_id; ordering per loan; invalid transitions stored and alerted | Reconcile with the lender's LMS; re-send corrected events | S2 | SDE-2 |
| Platform | Clock skew between nodes | Token validation, lockout windows, webhook time windows or business dates misjudged | Node time-sync monitoring; webhook rejection rate | Hosts use NTP; a small JWT clock tolerance (target 30 s); business dates derived from the database or one clock source | Fix time sync; affected webhook events re-sent by the LMS | S2 | Staging |
| Platform | Encryption key loss (master key or tenant data key) | Encrypted PII (PAN, phone, account numbers) cannot be read; searches by PAN fail | Decrypt failures; startup key check | Master key stored in Kubernetes Secrets and in an offline escrow procedure (Staff); restore drill includes keys | Restore the key from escrow. Without it the data is unrecoverable, which is why escrow is a Staff gate item | S0 | Staff |
| Platform | Secret leaked (JWT key, service token, LMS key) | Forged tokens or requests possible | gitleaks; anomaly in auth patterns | Short token lifetimes; overlapping rotation | Rotate the secret; revoke sessions; review audit | S0 | SDE-1 |

## Queue failure modes (PA-F-18)

One row per BullMQ queue in the [Data processing architecture](data-processing-architecture.md) catalogue. Every final failure also lands in the `failed-jobs` queue, which alerts.

| Queue | Failure mode | Effect on users | Detection | Mitigation | Recovery | Severity | Level |
|---|---|---|---|---|---|---|---|
| document.process | Job fails 3 times (parser error, store down) | Document FAILED with PROCESSING_ERROR; uploader notified | failed-jobs entry; oldest job age above 10 minutes | Retries with backoff; guarded claim | Reprocess from the UI after the cause is fixed | S2 | SDE-2 |
| profile.build | Job fails 3 times | Previous profile stays current; analyst notified | failed-jobs entry | Retries; versioned profiles | Manual rebuild | S3 | SDE-2 |
| assessment.run | Job fails 3 times or times out | Application returns to SUBMITTED; analyst notified | failed-jobs entry; assessment age alert | Retries; guarded state update | Manual re-run | S2 | SDE-2 |
| report.generate | Job fails 3 times | Report FAILED; requester notified | failed-jobs entry | Retries; file written before the row is ready | Request again | S3 | SDE-2 |
| notification.send | Email provider down | In-app notification still visible; email marked failed | failed-jobs entry; provider error rate | Retries | Resend after recovery | S3 | SDE-2 |
| consent.purge | Purge job fails | None visible; retention obligation at risk | failed-jobs entry; purge age alert (page) | Retries; idempotent deletes | Next maintenance run retries | S1 | SDE-2 |
| outbox.relay | Relay stopped or broker down | Events and reports delayed; no data loss | Oldest unpublished row older than 60 s | Lease-based single relay; rows stay until acknowledged | Relay resumes from the oldest row | S2 | SDE-3 |
| portfolio.dpd | Daily DPD run fails | Dashboard shows the last good business date | failed-jobs entry; missing snapshot for today | Retries; upsert per (loan, date) | Re-run for the date | S2 | SDE-3 |
| model.drift | Daily drift run fails | No drift result that day | failed-jobs entry; missing metric for today | Retries | Re-run for the date | S3 | SDE-3 |
| batch.rescore | A chunk fails | Batch FAILED with progress shown | failed-jobs entry | Chunk progress recorded; outbox rows unique per subject | Resume from the last chunk | S3 | SDE-3 |
