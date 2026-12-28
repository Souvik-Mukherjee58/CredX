# Service level objectives

This document turns the SLO targets of the [Observability strategy](../architecture/observability-strategy.md) into
queries over the metrics the API exposes today (`GET /metrics`, `apps/api/src/platform/metrics.js`). It also records
what has been measured against them. Targets come from the NFRs. Measured values come only from the runs cited.

- **Related documents:** [Runbooks](runbooks.md), [Capacity note](capacity.md),
  [Failure-mode analysis](../architecture/failure-mode-analysis.md).
- **Requirements:** NFR-REL-01, NFR-PERF-01, NFR-REL-03, NFR-OBS-01, FR-ML-03, FR-AUD-02.

## SLIs, SLOs and queries

Every metric below is labelled by route pattern (`/api/v1/loan-applications/:id`), never by raw URL, so no
identifier or personal data reaches a label.

| SLI | SLO (target) | Query (PromQL over the exposed metrics) | Alert (target) |
|---|---|---|---|
| Availability: non-5xx share of responses, excluding 429 | 99.5 % per month (NFR-REL-01) | `1 - sum(rate(credx_http_requests_total{status=~"5.."}[30d])) / sum(rate(credx_http_requests_total{status!="429"}[30d]))` | Burn rate: 14.4 times the budget over 1 h and 5 min windows ([runbook](runbooks.md#api-5xx-or-503-burst)) |
| Read latency p95 | Under 200 ms (NFR-PERF-01) | `histogram_quantile(0.95, sum by (le) (rate(credx_http_request_duration_seconds_bucket{method="GET"}[5m])))` | Above 0.2 s for 15 minutes |
| Write latency p95 | Under 400 ms (NFR-PERF-01) | Same with `method=~"POST\|PATCH\|DELETE"` | Above 0.4 s for 15 minutes |
| Event delivery: oldest unpublished outbox event | Under 60 s (NFR-REL-03) | `credx_outbox_oldest_unpublished_age_seconds` | Above 60 for 5 minutes ([runbook](runbooks.md#outbox-lag-or-dead-letters)) |
| Case opening: oldest event the consumer has not finished | Under 60 s | `credx_stream_oldest_unprocessed_age_seconds` | Above 60 for 5 minutes ([runbook](runbooks.md#outbox-lag-or-dead-letters)) |
| Dead letters | None waiting | `credx_outbox_dead_letters_waiting + on() sum(credx_stream_dead_letters_waiting)` | Above 0 ([runbook](runbooks.md#outbox-lag-or-dead-letters)) |
| Waiting for a connection | p95 under 100 ms | `histogram_quantile(0.95, sum by (le) (rate(credx_db_pool_acquire_seconds_bucket[5m])))` | Above 0.1 s for 15 minutes ([runbook](runbooks.md#requests-wait-for-a-database-connection)) |
| Work ended by a time limit | None in normal operation | `sum by (kind) (increase(credx_db_timeouts_total[5m]))` | Any `deadlock`; others above 5 in 5 minutes ([runbook](runbooks.md#database-work-ended-by-a-time-limit)) |
| Event backlog | Drains within 5 minutes | `credx_outbox_pending_events` | Growing for 10 minutes |
| Model drift | PSI below 0.1 normal, 0.1 to 0.25 warning, from 100 scored applications on (FR-ML-03) | `max by (model, feature) (credx_model_feature_psi)` | Above 0.25 creates a review task ([runbook](runbooks.md#model-drift-alert)) |
| Audit integrity | Chain verification passes (FR-AUD-02) | `GET /api/v1/audit-events/verify` per tenant, or `node scripts/verify-audit.js` for all; `credx_audit_checks_failed_total` | Any failure pages immediately ([runbook](runbooks.md#audit-chain-verification-fails)) |

The burn-rate factor 14.4 is the standard fast-burn value: at that rate a 30-day budget of 0.5 % lasts about 2 days,
which is the alert rule in the observability strategy.

## Measured against the targets

| SLI | Measured | Source |
|---|---|---|
| Read latency p95 (list of 25 applications, steady 12 requests/s) | 5.41 ms on a CI runner; 7.74 to 8.90 ms locally | [Load evidence](../evidence/phase-2/load/README.md) |
| Write latency p95 (create application) | 8.11 ms on a CI runner; 13.07 to 16.10 ms locally | Same |
| Error rate under that load | 0 % | Same |
| Availability while Redis is down | Non-auth routes keep answering; auth routes return 503 | `apps/api/tests/resilience/redis-down.test.js` |
| Behaviour while PostgreSQL restarts | 503 with `Retry-After`, never 500, then recovery without a restart of the API | `apps/api/tests/resilience/postgres-restart.test.js` |

Monthly availability and burn rate cannot be measured before a deployment exists (no deploys in this run). The load
test runs at 12 requests/s because it respects the API's rate limits; the 50 requests/s per pod target of
NFR-PERF-01 is still unmeasured (see the [Capacity note](capacity.md)).
