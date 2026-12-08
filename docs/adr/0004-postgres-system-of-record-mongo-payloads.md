# ADR-0004: PostgreSQL as system of record; MongoDB for payloads

## Status

Accepted

## Date

2026-12-08

## Context

The mandated stack includes both PostgreSQL and MongoDB, and duplicating facts across them causes drift (blueprint ADR-004).

## Decision

- **PostgreSQL:** every decision-relevant fact lives here.
- **MongoDB:** holds file bytes (GridFS), extraction output and detailed analysis payloads, referenced from Postgres by id and SHA-256.
- **Redis:** holds only rebuildable data.

## Alternatives considered

- **Documents fully in MongoDB:** loses transactional workflow state.
- **Everything in Postgres JSONB:** large payloads bloat the system of record.

## Advantages

Transactional workflow state, flexible large payloads, clear ownership per entity.

## Disadvantages

No transaction spans the two stores.

## Risks

Orphaned Mongo payloads, or a Postgres row pointing to a missing or altered payload.

## Consequences

- **Write order:** write the payload first, then the Postgres row with its hash.
- **Read check:** a hash check on read.
- **Cleanup:** a nightly orphan sweeper.
- **Affected documents:** [07 Database architecture](../architecture/07-database-architecture.md), [Data processing architecture](../architecture/data-processing-architecture.md), [Failure-mode analysis](../architecture/failure-mode-analysis.md).

## Related requirements

NFR-AUD-03, FR-FIN-04, FR-DOC-01.

## Related open decisions

None.
