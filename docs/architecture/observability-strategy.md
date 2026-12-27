# Observability strategy

This document specifies how CredX is observed: log schema, metrics, traces, SLIs and SLOs, alerts and dashboards, and when each capability arrives.

- **Source:** derived from blueprint sections 4 and 5 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Tracing and metrics tools:** the OpenTelemetry SDK, prom-client, Prometheus, Grafana, and Tempo or Jaeger are all **Proposed (OD-06d)** and unused until approved.
- **Related documents:** [12 Deployment architecture](12-deployment-architecture.md), [Failure-mode analysis](failure-mode-analysis.md), [Privacy and consent](../security/privacy-and-consent.md), [10 Event architecture](10-event-architecture.md).
- **ADRs:** [ADR-0001](../adr/0001-modular-monolith-plus-python-service.md), [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md).
- **Requirement:** NFR-OBS-01.

## Log schema

Every process writes one JSON object per line to standard output (pino in Node; the standard `logging` module with a JSON formatter in Python).

| Field | Type | Meaning |
|---|---|---|
| time | ISO 8601 UTC | Event time |
| level | string | trace, debug, info, warn, error, fatal |
| msg | string | Human-readable message, without PII |
| requestId | UUID | From `X-Request-Id`; also carried into jobs and events |
| orgId | UUID | Tenant, from the context (absent for platform events) |
| userId | UUID | Acting user, when known |
| module | string | CredX module, for example `loan-applications` |
| jobId | string | BullMQ job id, in workers |
| eventId | UUID | Kafka eventId, in consumers |
| traceId | string | W3C trace id (SDE-3) |
| durationMs | number | For request and job completion lines |
| errorCode | string | API error code (for example `VALIDATION_FAILED`) on failures |

**Redaction:** the exact redaction paths and the test that proves them are in [Privacy and consent](../security/privacy-and-consent.md) (NFR-SEC-11). Logs never contain PAN, phone, account numbers, passwords, tokens, keys or raw transaction descriptions.

## Metrics (SDE-3)

| Area | Metric | Labels |
|---|---|---|
| HTTP (RED) | Request rate, error rate (4xx and 5xx separately), latency histogram | route template, method, status class (never ids or orgId values, to keep cardinality bounded) |
| BullMQ | Queue depth (waiting, delayed, active), age of oldest waiting job, completed and failed counts, failed-jobs queue size, per-tenant guard delays | queue |
| Outbox | Unpublished row count, age of oldest unpublished row, publish errors | topic |
| Kafka consumers | Consumer lag, processing latency, DLQ count | consumer group, topic |
| Redis Streams consumers (built, finish run task 10; read at scrape time from Redis because the worker has no HTTP port) | `credx_stream_failed_messages`, `credx_stream_dead_lettered_messages` (counted by the consumer), `credx_stream_dead_letters_waiting`, `credx_stream_consumer_lag`, `credx_stream_consumer_pending`, `credx_stream_oldest_unprocessed_age_seconds` | stream, group |
| Outbox dead letters (built) | `credx_outbox_dead_letters_waiting`: over every tenant (platform function of the same name) | none |
| Audit checks (built) | `credx_audit_checks_failed_total`: chain checks through the API that found a broken chain | none |
| Underwriting (built, task 10) | `credx_underwriting_oldest_unclaimed_case_age_seconds`: oldest NEW or QUEUED case over every tenant (platform function `credx_oldest_unclaimed_case`) | none |
| Python service | Request latency and error rate per endpoint | endpoint |
| Model inference | Inference latency, POLICY_ONLY count | model name, model version |
| Drift | PSI per monitored feature and for the score | model version, feature |
| Database | Pool in-use and waiting connections, query latency | pool |
| Business | Applications by state, decision turnaround (submitted to decided), approval rate, documents REJECTED by reason (for example NO_TEXT_LAYER) | state, reason |

## Tracing (SDE-3)

OpenTelemetry (Proposed, OD-06d) propagates W3C trace context:
- **HTTP:** through the `traceparent` header, from the API to the Python service.
- **BullMQ:** in the job data (`traceContext`), so a worker span continues the request's trace.
- **Kafka:** in the envelope `traceparent` field and in message headers, through the outbox, Python and back to Node.

**Built without OpenTelemetry (finish run, task 10):** the request id is the correlation id. The API puts it on every log line and audit event, the outbox row carries it (`correlation_id`), the stream envelope carries it (`correlationId`), and the consumer handles each entry under it, so the consumer's log lines (`event handled`, retries, dead letters) and the audit events its handler writes carry the same `requestId`. An event with no request id is handled under a new one.

Spans carry ids only, never PII. One statement upload, and one batch rescore, must each be visible as a single trace across API, worker, Kafka and Python (NFR-OBS-01, SDE-3 gate).

## SLIs, SLOs, alerts and dashboards

All values are **targets** taken from the NFRs. SLOs and alerting arrive at Staff level; error budgets at Principal level.

| SLI | SLO (target) | Source NFR | Alert rule (target) |
|---|---|---|---|
| API availability (non-5xx responses / all responses, excluding 429) | 99.5% monthly; 99.9% at Principal | NFR-REL-01 | Burn-rate alert when the monthly budget would be spent in under 2 days |
| Read latency p95 | Under 200 ms | NFR-PERF-01 | p95 above target for 15 minutes |
| Write latency p95 | Under 400 ms | NFR-PERF-01 | p95 above target for 15 minutes |
| Statement processing p95 (upload to PROCESSED) | Under 2 minutes | NFR-PERF-02 | p95 above target for 30 minutes, or oldest document.process job older than 10 minutes |
| PD inference p95 including SHAP | Under 300 ms | NFR-PERF-03 | p95 above target for 15 minutes; any POLICY_ONLY spike |
| Job durability | 0 lost jobs | NFR-REL-02 | Any job in the failed-jobs queue |
| Event delivery | Outbox oldest unpublished under 60 s; consumer lag drained within 5 minutes | NFR-REL-03 | Oldest unpublished above 60 s; lag growing for 10 minutes; any DLQ message |
| Model drift | PSI below 0.1 normal; 0.1 to 0.25 warn; above 0.25 alert | FR-ML-03 | PSI above 0.25 creates a review task |
| Audit integrity | Chain verification passes | FR-AUD-02 | Any verification failure (page immediately) |

**Queue alerts (PA-F-18, targets):** every queue alerts on any entry in `failed-jobs` naming it. In addition: `document.process` oldest job above 10 minutes; `assessment.run` oldest job above 5 minutes; `consent.purge` any job older than 24 hours (pages, because a retention obligation is at risk); `outbox.relay` oldest unpublished row above 60 s; `portfolio.dpd` and `model.drift` no successful run for today's business date by 06:00; `batch.rescore` no progress for 30 minutes. The queues are listed with their failure modes in [Failure-mode analysis](failure-mode-analysis.md).

**Dashboards:**
1. **API:** RED per route, error codes, rate-limit rejections.
2. **Jobs:** depth, age, failures per queue, per-tenant guard delays.
3. **Events:** outbox lag, consumer lag, DLQ volume.
4. **ML:** inference latency, POLICY_ONLY count, PSI per feature and score, model versions in use.
5. **Business:** applications by state, turnaround, approval rate, rejection reasons for documents.

## Audit trail versus logs

| | Audit trail (`audit_events`) | Logs |
|---|---|---|
| Nature | Business record of who did what to which entity | Operational diagnostics |
| Completeness | **Never sampled**; written in the same transaction as the change; a rolled-back change has no audit event | Info and above always kept; debug may be sampled or disabled in production |
| Integrity | Append-only, hash-chained (SDE-2), verified | Not tamper-evident |
| Retention | R-AUDIT (8 years, configurable) | R-LOGS (90 days) |
| Access | AUDITOR and ORG_OWNER through the API | Operators only |
| Content | PII-redacted before and after values | No PII at all |

Neither replaces the other. An incident investigation uses logs and traces for how, and the audit trail for what and who.

## Capability by level

| Level | Observability capability |
|---|---|
| SDE-1 | Structured JSON logs with requestId, orgId and userId; redaction; `/healthz` and `/readyz` |
| SDE-2 | Job logs with jobId; failed-jobs alerts; audit chain verification endpoint |
| SDE-3 | Metrics (RED, queues, outbox, consumer lag, Python, inference, PSI, pool, business); traces across API, worker, Kafka and Python; dashboards (OD-06d) |
| Staff | SLOs and alert rules on the SLIs above; runbooks linked from alerts |
| Principal | Error budgets and burn-rate alerting; budget policy (feature freeze when exhausted) |
