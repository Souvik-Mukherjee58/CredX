# ADR-0020: Outbox relay publishes to Redis Streams until Kafka exists

## Status

Proposed (quality run of 2026-12-15; needs owner acceptance, see DECISIONS-PENDING item 20). Interim step inside [ADR-0008](0008-bullmq-first-kafka-at-sde3-via-outbox.md).

## Date

2026-12-15

## Context

10 Event architecture specifies a transactional outbox relayed to Kafka (SDE-3, kafkajs). Kafka is not in the stack yet. The quality run asks for the outbox now: events written in the same transaction as the change, a relay with leases, retries with backoff, a dead-letter table, a replay command, and proof that a relay killed mid-lease still leads to exactly one side effect.

## Decision

Build the outbox exactly as 10 describes (table, ordering, at-least-once relay, consumer deduplication in `processed_events`) with three additions the quality run asks for: a row lease (`lease_owner`, `lease_until`) so a crashed relay's rows are retried after the lease expires; exponential backoff (`next_attempt_at`, 1 s doubling to 5 minutes); and `outbox_events` rows moving to `outbox_dead_letters` after 8 failed attempts, from where a tenant-scoped replay command (dry run unless `--execute`) puts them back. The relay publishes through a small sink interface; the runtime sink appends to a Redis Stream per topic (`events:<topic>`), keyed by aggregate id in the entry. Swapping in the kafkajs producer later changes only the sink.

Ordering (added after the Gate 2 audit, G2-F-02 and R2-F-04): an event is not claimed while an earlier event of the
same aggregate waits for a retry, is leased by another relay, or sits in the dead letters unreplayed. Later events of
that aggregate are therefore **parked** behind a dead letter until the replay command puts it back, with its original
time and id, so it is published first. Relay claims are serialized by a PostgreSQL advisory lock, so this holds with
several relays.

Code: `apps/api/src/platform/outbox.js`, `apps/api/src/worker.js`, `apps/api/scripts/outbox-replay.js`. Tests: `apps/api/tests/integration/outbox.test.js`.

## Alternatives considered

- Wait for Kafka: no event path to test until SDE-3.
- BullMQ jobs as the sink: BullMQ is for work, not facts (ADR-0010 keeps the roles apart).

## Advantages

The write side, ordering, retries, dead letters and deduplication are final; only the transport is interim.

## Disadvantages

Redis Streams are not durable to the degree Kafka is configured to be (acks all, replication).

## Risks

An event acknowledged by Redis could be lost if Redis loses data before a consumer reads it. Detection: consumers record every processed event id; reconciliation can compare outbox ids with processed ids.

## Consequences

When Kafka arrives, implement a kafkajs sink with the producer settings of 10 and retire the Redis sink; this ADR is then superseded.

## Related requirements

NFR-FIN-07, NFR-REL-02, NFR-REL-03

## Related open decisions

OD-03, OD-04
