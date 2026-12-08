# ADR-0008: BullMQ first, Kafka at SDE-3 through a transactional outbox

## Status

Accepted

## Date

2026-12-08

## Context

Kafka is mandated where justified. At SDE-1 and SDE-2 nothing needs a log-based stream, but jobs need retries and dead-letter handling (blueprint ADR-008). The timing of Kafka is still open under OD-03.

## Decision

- **Jobs:** BullMQ from SDE-2.
- **Kafka:** introduced at SDE-3 for loan lifecycle, repayment, transaction and risk facts, published through an outbox table with idempotent consumers. This follows OD-03 option (a); options (b) and (c) would move the same design earlier.
- **Written rule:** jobs ("do this once") go to BullMQ; facts ("this happened") go to Kafka.

## Alternatives considered

- **Kafka from day one:** complexity before need.
- **Dual writes to the database and Kafka:** lost or phantom events.

## Advantages

Complexity arrives with need; the outbox avoids lost or phantom events.

## Disadvantages

Two asynchronous mechanisms coexist.

## Risks

Teams misuse Kafka as a job queue.

## Consequences

- **Queue catalogue:** the BullMQ catalogue is in [Data processing architecture](../architecture/data-processing-architecture.md).
- **Outbox and topics:** in [10 Event architecture](../architecture/10-event-architecture.md).
- **Roadmap:** [14 Engineering roadmap](../roadmap/14-engineering-roadmap.md) shows OD-03 as a decision point.
- **Reliability tests:** outbox crash and replay tests are mandatory at SDE-3.

## Related requirements

NFR-REL-02, NFR-REL-03, NFR-FIN-07.

## Related open decisions

OD-03 (Kafka timing).
