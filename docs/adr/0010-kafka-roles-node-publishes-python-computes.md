# ADR-0010: Kafka roles: Node publishes facts, Python computes

## Status

Accepted

## Date

2026-12-08

## Context

From SDE-3, Node and Python both use Kafka. Without clear roles, Python could become a second writer of business state, bypassing tenant scoping, transactions and audit.

## Decision

1. **Node publishes:** the Node.js monolith publishes **all business facts** through the transactional outbox, using kafkajs.
2. **Python consumes batch work:** scoring requests, transactions-ingested and LMS loan events.
3. **Python publishes results only:** scoring results only (PD, repayment-miss and anomaly results), using confluent-kafka (Proposed, OD-04).
4. **Node writes results:** Node consumes the results and writes them (inference records, risk signals) idempotently.
5. **Python never touches databases:** not PostgreSQL, MongoDB or Redis.
6. **Interactive scoring stays on HTTP:** scoring for one application stays on HTTP ([ADR-0006](0006-python-intelligence-service-over-http.md)).

## Alternatives considered

- **Python writes results to Postgres directly:** a second writer, outside tenant context and audit.
- **Python publishes business facts:** splits ownership of facts.
- **All Node-to-Python traffic on Kafka:** wrong for interactive requests.

## Advantages

- **One writer of business state.**
- **Statelessness:** Python stays stateless and scales on partitions.
- **Effectively-once side effects** through Node's idempotent consumers.

## Disadvantages

- **Payload size:** events must carry the inputs Python needs (bounded windows), which makes payloads larger.

## Risks

- **PII in payloads:** feature inputs could leak PII into topics. This is mitigated by the per-topic PII policy and the no-PII scan.

## Consequences

- **Topics and consumers:** the topic catalogue, consumer groups and processed_events table are in [10 Event architecture](../architecture/10-event-architecture.md).
- **Batch flow:** the batch rescore flow is in [09 ML architecture](../architecture/09-ml-architecture.md).
- **Threat model:** entries T-14 and T-27 in the [threat model](../security/threat-model.md).

## Related requirements

NFR-REL-03, FR-ASM-03, FR-ML-02, NFR-SEC-04, NFR-SEC-10.

## Related open decisions

OD-03 (Kafka timing), OD-04 (Python Kafka client).
