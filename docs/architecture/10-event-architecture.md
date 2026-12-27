# 10 Event architecture (A10)

This document specifies how CredX publishes business facts and computation results through Kafka, from SDE-3: what goes to Kafka, who produces and consumes each topic, the envelope, the outbox, consumer idempotency, delivery semantics and replay.

- **Source:** derived from blueprint sections 5, 7 and 9 and ADR-006 and ADR-008 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:**
  - [05 System architecture](05-system-architecture.md): interaction rules.
  - [06 Domain model](06-domain-model.md): domain events catalogue.
  - [07 Database architecture](07-database-architecture.md).
  - [Data processing architecture](data-processing-architecture.md): the outbox.relay and batch.rescore queues.
  - [09 ML architecture](09-ml-architecture.md).
- **Requirements:** NFR-REL-03, NFR-AUD-01, NFR-AUD-03, NFR-SEC-04, NFR-OBS-01, FR-ASM-03, FR-PF-01 to FR-PF-05, FR-ML-02 and NFR-PERF-04 in [04 Requirements](../product/04-requirements.md).
- **Open decisions:** Kafka timing is OD-03, still Open. This document assumes option (a), introduction at SDE-3. The Python Kafka client is OD-04 (confluent-kafka, Proposed).

## When Kafka is used, and when it is not

**Rule (ADR-008): jobs go to BullMQ, facts go to Kafka.**

| Use Kafka when | Use BullMQ (or a plain call) when |
|---|---|
| The message is a **fact** ("this happened") that several independently scaling consumers need | The message is a **job** ("do this once") with one consumer |
| Consumers need ordering **per aggregate** and the ability to **replay** history | The work is part of a request, or a CRUD operation |
| Producer and consumers are different runtimes (Node and Python) and should not call each other synchronously | The work needs per-tenant concurrency control and retries with a dead-letter path (BullMQ catalogue) |

**Never on Kafka:**
- CRUD.
- Request and response calls with a user waiting (single scoring uses HTTP).
- Single-consumer jobs.
- Anything that should be a database transaction.

**Alternatives under OD-03:** (b) Kafka in Compose and CI from SDE-1 with no producers, or (c) outbox and lifecycle producers from SDE-2. If OD-03 picks one of these, this document's design is unchanged; only the level column moves.

## Producer ownership

1. **Node publishes business facts.** Only the Node.js monolith publishes business facts (applications, decisions, loans, repayments, signals). It always publishes through the **transactional outbox**, never by writing to the database and Kafka separately.
2. **Python publishes only computation results.** These are scoring, repayment-miss and anomaly results, on `credx.scoring-results.v1`. Python has no database, so it produces directly with an idempotent producer.
3. **Python never connects to PostgreSQL, MongoDB or Redis.** Everything Python needs arrives in the event or HTTP payload. Everything it produces is written to the database by a Node consumer.
4. **Tenant identification:** every event carries `organizationId`. Consumers open the tenant context from it before any database work, including RLS `SET LOCAL` from SDE-2.

## Event envelope

Every message value is JSON in this envelope:

```json
{
  "eventId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a11",
  "eventType": "loan_application.submitted",
  "schemaVersion": 1,
  "occurredAt": "2026-12-08T10:15:00Z",
  "organizationId": "0190f6a2-0000-7000-8000-000000000001",
  "aggregateType": "loan_application",
  "aggregateId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a99",
  "correlationId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12",
  "causationId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a10",
  "producer": "credx-api@<git-sha>",
  "traceparent": "00-<trace-id>-<span-id>-01",
  "payload": { }
}
```

| Field | Meaning |
|---|---|
| eventId | UUIDv7; equals `outbox_events.id`; the deduplication key for consumers |
| eventType | Domain event name from [06 Domain model](06-domain-model.md), for example `loan_application.submitted` |
| schemaVersion | Integer version of this event type's payload schema |
| occurredAt | UTC instant the fact happened (the business transaction's commit time) |
| organizationId | Tenant; required in every event |
| aggregateType, aggregateId | The aggregate the fact is about; aggregateId is usually the partition key |
| correlationId | The originating request id (or batch id) that started the chain |
| causationId | The eventId (or request id) that directly caused this event |
| producer | Runtime and code version |
| traceparent | W3C trace context, so traces span API, worker, Kafka and Python (NFR-OBS-01) |

Kafka message headers repeat `eventId`, `eventType`, `schemaVersion`, `organizationId` and `traceparent`, so consumers and tooling can route or drop messages without parsing the body.

## Topic catalogue

**Applies to every topic:**
- **Values:** retention values are **targets** confirmed at Staff level.
- **PII rule:** no topic carries names, PAN, phone numbers, account numbers or raw transaction descriptions (NFR-SEC-04). Ids, money, dates, categories and codes are allowed.
- **Network:** all topics are internal to the cluster network.

| Topic | Key | Producer (runtime) | Consumers (runtime and group id) | Payload summary | PII policy | Retention | Level |
|---|---|---|---|---|---|---|---|
| credx.loan-applications.v1 | applicationId | Node, outbox (loan-applications module) | Node `node-reporting`; Node `node-notifications` | Lifecycle facts: submitted, assessed, decided (approved, conditionally approved, rejected), withdrawn, expired, booked. Ids, status from and to, product id, amount (Money), assessment id, recommendation | No borrower identifiers beyond borrowerId (a UUID) | 30 days | SDE-3 |
| credx.underwriting-decisions.v1 | applicationId | Node, outbox (underwriting module) | Node `node-reporting`; Node `node-portfolio` | Decision, decided-by user id, checker id, reason codes, override flag, sanction offer id and terms | Staff user ids only; no justification text (it may contain PII; it stays in Postgres) | 30 days | SDE-3 |
| credx.lms-loan-events.v1 | loanId | Node, outbox written in the same transaction that stores the LMS webhook (portfolio module) | Node `node-portfolio-dpd`; Python `py-behaviour-features` | Booking, repayment and status facts, plus a bounded repayment summary for the loan (last 12 instalments: due date, amounts, paid on, days late) so Python needs no state | Loan id and amounts only | 30 days | SDE-3 |
| credx.transactions-ingested.v1 | borrowerId | Node, outbox after transactions commit (transactions module) | Node `node-reporting`; Python `py-anomaly-detector` | Statement period id and **non-PII rows only**: txnDate, amountMinor, direction, category, balanceMinor. Messages over 900 KB are split by month, with part numbers in the payload. | No descriptions, counterparties or account numbers | 7 days | SDE-3 |
| credx.scoring-requests.v1 | subjectId (loanId or applicationId) | Node, outbox written by the batch.rescore job (credit-assessment module) | Python `py-batch-scorer` | requestEventId (= eventId), batchId, subject type and id, modelName, modelVersion, artifactSha256, cut-off, feature inputs (non-PII transaction rows and application terms) | No names, PAN, phone or account numbers | 7 days | SDE-3 |
| credx.scoring-results.v1 | subjectId | **Python**, idempotent producer (`py-batch-scorer`, `py-behaviour-features`, `py-anomaly-detector`) | Node `node-model-results`: writes inference_records and risk_signals idempotently (unique on requestEventId) | requestEventId, resultType (PD, REPAYMENT_MISS, CASHFLOW_ANOMALY), modelName, modelVersion, featureVersion, featureVectorSha256, output (decimal strings), top reasons, latencyMs | Ids and numbers only | 7 days | SDE-3 |
| credx.risk-signals.v1 | loanId | Node, outbox (portfolio module) | Node `node-notifications`; Node `node-reporting` | Signal type, severity, value, business date detected, source result id | Ids and numbers only | 30 days | SDE-3 |
| `<topic>.dlq` (one per topic above) | Same as source | The consumer that gave up (Node or Python) | Operators (inspection and controlled re-drive) | The original message unchanged, plus error headers | Same as the source topic | 30 days | SDE-3 |

**Domain events to topics.** Every domain event in [06 Domain model](06-domain-model.md) is recorded in the outbox from SDE-3. Only those mapped here are published at SDE-3; the rest stay unpublished until a consumer needs them.

| Topic | Domain events |
|---|---|
| credx.loan-applications.v1 | loan_application.submitted, loan_application.withdrawn, loan_application.assessed (built), loan_application.referred_to_checker (built), loan_application.returned_to_underwriter (built), loan_application.conditions_met (built), credit_assessment.completed, loan_application.approved, loan_application.conditionally_approved, loan_application.rejected, loan_application.expired, loan.booked |
| credx.underwriting-decisions.v1 | underwriting_decision.recorded, sanction_offer.generated |
| credx.lms-loan-events.v1 | loan.booked, repayment.received, loan.status_changed |

**Dual publication (PA-F-17):** `loan.booked` is written as two outbox rows in the same transaction, one per topic: `credx.loan-applications.v1` closes the application's story and `credx.lms-loan-events.v1` opens the loan's. Both rows share the business transaction but have different event ids; consumers deduplicate per topic.
| credx.transactions-ingested.v1 | document.processed (with the period's rows) |
| credx.risk-signals.v1 | risk_signal.raised, loan.dpd_changed |

## Partitioning

- **Partition key:** the aggregate id (applicationId, loanId, borrowerId or subjectId), **never the tenant**. One large tenant must not create a hot partition.
- **Ordering** is guaranteed only per aggregate (per key). Consumers must not assume ordering across aggregates or across topics.
- **Partition counts:**
  - **Development:** 3 per topic.
  - **Production:** a Staff-level capacity decision, with an initial **target of 12** per topic, to confirm with SDE-3 measurements.
  - **Increasing the count later** changes key-to-partition mapping. It needs a planned migration (drain, then increase) and is never done silently.

## Schemas

- **Location:** JSON Schema files at `contracts/events/<eventType>.v<N>.schema.json`, created at SDE-3. Each covers the envelope plus that event's payload.
- **Producer validation:** Node validates the payload before writing it to the outbox, so an invalid event is a failed business transaction, never a bad message. Python validates results before producing them.
- **Consumer validation:** consumers validate on read. A message that fails validation is a poison message and goes straight to the DLQ.
- **Compatibility rule:**
  - **Within a version:** only additive, optional fields.
  - **Breaking changes:** create `v<N+1>` (a new topic suffix when the topic itself changes, for example `credx.loan-applications.v2`). Producers dual-publish both versions for a documented window until every consumer has moved.
- **Registry:** there is no schema-registry server. Schemas live in the repository and are checked by contract tests in Jest and Pytest.

## Transactional outbox

`outbox_events` (Postgres, SDE-3; summary in [07 Database architecture](07-database-architecture.md)):

| Column | Type | Description |
|---|---|---|
| id | UUID | UUIDv7; becomes the envelope eventId |
| organization_id | UUID | Tenant |
| aggregate_type | TEXT | For example loan_application |
| aggregate_id | UUID | Partition key source |
| event_type | TEXT | Domain event name |
| schema_version | INT | Payload schema version |
| topic | TEXT | Destination topic |
| payload | JSONB | Validated, PII-free payload |
| correlation_id, causation_id | UUID | As in the envelope |
| traceparent | TEXT | Trace context at write time |
| created_at | TIMESTAMPTZ | Commit time of the business transaction |
| published_at | TIMESTAMPTZ | NULL until the broker acknowledges |
| publish_attempts | INT | Relay attempts |
| last_error | TEXT | Last relay error (no PII) |

- **Index:** `idx_outbox_events_unpublished (created_at, id) WHERE published_at IS NULL`.
- **Tenant handling:** the outbox is written under the tenant's RLS context. The relay claims due rows of every tenant through the reviewed `SECURITY DEFINER` function `credx_outbox_claim`, then marks each row inside its own tenant (multi-tenancy layer 3).

**Writing.** The owning service inserts the outbox row **in the same Postgres transaction** as the state change and its audit event (NFR-FIN-07). Either all three commit, or none does.

**Relaying** (the `outbox.relay` repeatable job in the worker; see [Data processing architecture](data-processing-architecture.md)):
1. **Single relay:** acquire the Redis lock `lock:outbox-relay` (30-second lease), so only one relay runs at a time cluster-wide. This preserves per-aggregate order.
2. **Select a batch:** `SELECT ... FROM outbox_events WHERE published_at IS NULL ORDER BY created_at, id LIMIT 100 FOR UPDATE SKIP LOCKED`. SKIP LOCKED is a second safeguard.
3. **Publish:** with the kafkajs producer configured `idempotent: true`, `acks: all` (-1) and `maxInFlightRequests: 1`, keyed by aggregate id, with the envelope and headers.
4. **Mark published:** after the broker acknowledges, set `published_at = now()` for the batch and commit.
5. **On a publish error:** increment `publish_attempts`, store `last_error`, and stop the batch at the failing row, so later events of the same aggregate are not published ahead of it. Alert when the oldest unpublished row is older than 60 seconds (target). When the sink cannot be reached, or refuses every event, the pass ends and no attempt is counted: an outage of any length dead-letters nothing.
6. **Cleanup:** published rows are purged 7 days after `published_at` by the maintenance queue.

**Crash between publish and marking.** If the relay crashes after Kafka acknowledged but before `published_at` was committed, the batch is published again. This is the at-least-once case. Consumers deduplicate on eventId.

## Node consumers

**Built until Kafka exists (ADR-0020):** the worker's submission consumer reads `events:credx.loan-applications.v1` in the Redis consumer group `underwriting-cases` and opens one underwriting case per `loan_application.submitted` (`apps/api/src/platform/stream-consumer.js`). It follows the steps below with Redis Streams in place of kafkajs: `XREADGROUP` delivers an entry to one consumer; the dedupe row and the case share one transaction in the event's tenant; `XACK` only after the commit; `XAUTOCLAIM` takes over entries idle for 30 seconds; an invalid envelope, an unknown application, or a fifth delivery goes to `<stream>:dlq` and is acknowledged. Kill tests at both crash points prove exactly one case. When Redis restarted or lost its data, the worker publishes again every event of the last seven days that the group never processed (`apps/api/src/platform/stream-recovery.js`); events in the dead-letter stream stay there.

**Client and configuration (Kafka, SDE-3 target):**
- **Library:** kafkajs (mandated at SDE-3).
- **Per consumer group:** `autoCommit: false`; each message processed in order within its partition.

**Processing a message:**
1. **Parse and validate** the envelope and payload. On failure it is a poison message: publish to `<topic>.dlq` immediately with error headers, commit the offset, and alert.
2. **Open the tenant context** from `organizationId`.
3. **In one Postgres transaction:**
   - `INSERT INTO processed_events (consumer_group, event_id, ...) ON CONFLICT DO NOTHING`.
   - If no row was inserted, the event was already processed: skip the side effect.
   - Otherwise perform the side effect (for example write an inference record, create a notification, update a read model) and commit.
4. **Commit the Kafka offset after processing**, never before.
5. **Retries:**
   - **In process:** on a retryable error, 3 retries with backoff of 1, 2 and 4 seconds.
   - **After the last retry:** publish to `<topic>.dlq` with headers `x-error-class`, `x-error-message` (no PII), `x-original-topic`, `x-original-partition`, `x-original-offset` and `x-consumer-group`. Then commit the offset and raise an alert.
   - **Why not keep retrying:** the partition must not stall behind one bad message.
6. **What users see on DLQ:**
   - **Reporting and notification consumers:** a delayed or missing read-model update or notification.
   - **`node-model-results`:** a missing score, which leaves the assessment or monitoring view at its previous state.

   Operators re-drive a DLQ message after fixing the cause, and the idempotency check makes re-drive safe.

**`processed_events` (Postgres, SDE-3):**

| Column | Type | Description |
|---|---|---|
| consumer_group | TEXT | For example node-model-results |
| event_id | UUID | Envelope eventId |
| organization_id | UUID | Tenant |
| topic | TEXT | |
| partition | INT | |
| kafka_offset | BIGINT | Offset processed (diagnostics) |
| processed_at | TIMESTAMPTZ | |

- **Primary key:** `(consumer_group, event_id)`.
- **Purge:** rows are purged after the longest topic retention plus 7 days. Older events can no longer be replayed from Kafka.

**`inference_records`** (Postgres, SDE-3; append-only), written by `node-model-results` and by the synchronous scoring path:

| Column | Type | Description |
|---|---|---|
| organization_id | UUID | |
| id | UUID | |
| model_version_id | UUID | Composite FK to model_versions |
| model_name | TEXT | pd, repayment_miss, cashflow_anomaly, cashflow_forecast |
| subject_type, subject_id | TEXT, UUID | application or loan |
| request_event_id | UUID | Kafka requestEventId (batch and stream); NULL for synchronous calls |
| request_id | UUID | HTTP request id (synchronous calls) |
| feature_version | TEXT | |
| feature_vector_sha256 | CHAR(64) | |
| output | JSONB | For example `{ "pd": "<decimal string>", "riskGrade": "<grade>" }` (format only) |
| top_reasons | JSONB | Code, contribution (decimal string), dictionary version |
| latency_ms | INT | |
| source | TEXT | SYNC, BATCH, STREAM |
| created_at | TIMESTAMPTZ | |

- **Unique:** `(organization_id, request_event_id) WHERE request_event_id IS NOT NULL`, so a duplicate result is a no-op.
- **Append-only trigger** (NFR-AUD-02).

## Python consumers

**Client and configuration:**
- **Library:** confluent-kafka (Proposed, OD-04).
- **Consumer groups:** `py-batch-scorer`, `py-behaviour-features` and `py-anomaly-detector`.
- **Consumer settings:** `enable.auto.commit = false`.
- **Producer settings:** the result producer uses `enable.idempotence = true` and `acks = all`.

**Processing a message:**
1. **Validate** the request against its JSON Schema. If invalid, produce it to `<topic>.dlq` with error headers, commit, and alert.
2. **Verify the model artifact hash** (`artifactSha256`) and compute features and outputs.
3. **Produce** the result to `credx.scoring-results.v1`, keyed by subjectId, and wait for the delivery report.
4. **Commit the offset** only after the result's delivery is confirmed.

**Retries:** a retryable error (for example the broker is unavailable) is retried in process with backoff. A computation error that is deterministic for the input goes to the DLQ after one attempt.

**Determinism and duplicates:**
- Results are deterministic for `(requestEventId, modelVersion)`: same inputs, same feature code, same artifact.
- A crash after producing but before committing reprocesses the request and produces an identical duplicate result. Node deduplicates it on requestEventId. Requests are reprocessed, never lost.
- **Python is stateless:** every request carries the data it needs (bounded windows), so there is no Python state store to lose.

## Delivery semantics

CredX provides **at-least-once transport with effectively-once side effects through idempotency**:
- **Outbox to Kafka:** at least once (crash between publish and marking).
- **Kafka to consumers:** at least once (offsets are committed after processing).
- **Side effects:** effectively once, because every consumer side effect is guarded by `processed_events` or a unique business key (requestEventId, external_event_id).

CredX makes **no exactly-once claims**, and does not use Kafka transactions.

## Replay procedure

Replay is safe because every consumer is idempotent (NFR-REL-03).

1. Stop the consumer group (scale its consumers to zero).
2. Reset its offsets using the Kafka command-line tools shipped with Kafka:
   - `kafka-consumer-groups --bootstrap-server <broker> --group <group> --topic <topic> --reset-offsets --to-earliest --execute`
   - or `--to-datetime <ISO time>` for a partial replay.
3. Restart the consumers and watch consumer lag and DLQ volume.
4. Record the replay (who, when, group, topic, range) as an operations note.

**Verification test (SDE-3 gate):**
1. Replay a topic once and take a checksum of every table the consumer writes.
2. Replay it a second time.
3. The checksums must be identical: the second replay changes nothing.

## Diagrams

```mermaid
flowchart LR
    svc["Node service<br/>state change"] -- "one Postgres transaction" --> tx[("business row + audit_events + outbox_events")]
    tx --> relay["outbox.relay job<br/>lock, SKIP LOCKED, batch of 100"]
    relay -- "idempotent producer, acks all" --> topic[["Kafka topic<br/>key = aggregate id"]]
    relay -- "after ack: set published_at" --> tx
    topic --> cons["Node consumer group"]
    cons -- "one transaction: processed_events insert + side effect" --> db[("PostgreSQL")]
    cons -- "then commit offset" --> topic
    cons -- "3 retries failed or poison message" --> dlq[["topic.dlq + alert"]]
```

The flowchart shows a fact moving from a Node transaction through the outbox and relay to Kafka, and a Node consumer applying it once through processed_events, with failures routed to the dead-letter topic.

```mermaid
sequenceDiagram
    actor RM as Risk manager
    participant API as API process
    participant W as Worker (batch.rescore)
    participant PG as PostgreSQL
    participant K as Kafka
    participant PY as py-batch-scorer
    participant NR as node-model-results
    RM->>API: Start batch rescore for a segment
    API->>W: Enqueue batch.rescore
    W->>PG: Per chunk of 500 - outbox rows for credx.scoring-requests.v1, progress row
    W->>K: outbox.relay publishes scoring requests (key subjectId)
    K->>PY: Scoring request
    PY->>PY: Verify artifact hash, compute features, score, SHAP
    PY->>K: Result to credx.scoring-results.v1, then commit offset
    K->>NR: Scoring result
    NR->>PG: One transaction - processed_events, inference_records (unique requestEventId), risk_signals if thresholds crossed
    NR->>K: Commit offset
    NR->>PG: Update batch progress, notify risk manager when complete
```

The sequence shows a batch rescoring round trip: Node turns a batch into scoring-request events, Python scores them statelessly and publishes results, and Node writes the results idempotently.

## Local development

**At SDE-3:**
- **Broker:** Docker Compose adds a single-broker Kafka in **KRaft mode** (no ZooKeeper), with 3 partitions per topic.
- **Topic creation:** an init container creates the topics and their `.dlq` topics from a versioned topic list.
- **Production:** uses 3 brokers (blueprint section 5).
- **Earlier introduction:** if OD-03 is decided as (b) or (c), the same Compose service arrives at that earlier level.

**Security:**
- **Network:** traffic stays inside the cluster network, and a NetworkPolicy limits broker access to the api, worker and intelligence pods.
- **Encryption and authentication:** TLS and per-client authentication (SASL or mTLS) are evaluated at Staff level, together with the mTLS decision in blueprint section 10.

## Tests required by this design

| Test | Level | What it proves |
|---|---|---|
| Consumer idempotency under replay | SDE-3 | Replaying a topic twice leaves the database unchanged after the first replay (NFR-REL-03) |
| Outbox crash between commit and publish | SDE-3 | Killing the relay after the business commit but before publish leads to the event being published once on restart |
| Outbox crash between publish and marking | SDE-3 | A duplicate publish is absorbed by consumer deduplication; no duplicate side effect |
| DLQ routing | SDE-3 | A poison message goes to `<topic>.dlq` with error headers, the offset advances, and an alert fires |
| Python duplicate result | SDE-3 | Two results with the same requestEventId create one inference record |
| Per-aggregate ordering | SDE-3 | Events for one application arrive at consumers in commit order |
| No PII in topics | SDE-3 | A scan of produced messages in the journey test finds no PAN, phone or account number patterns (NFR-SEC-04) |
| Trace continuity | SDE-3 | One batch rescore shows a single trace across API, worker, Kafka and Python (NFR-OBS-01) |

## Performance targets

| Requirement | Target | How it will be measured |
|---|---|---|
| NFR-PERF-04 | Target: rescore 100k loans in under 30 minutes (Staff) | Time from the first scoring-request outbox row to the last committed inference record for a synthetic 100k-loan batch, with partitions, consumer counts and hardware stated |

## Related ADRs

- [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md): BullMQ first, Kafka at SDE-3 via outbox
- [ADR-0010](../adr/0010-kafka-roles-node-publishes-python-computes.md): Kafka roles: Node publishes, Python computes
