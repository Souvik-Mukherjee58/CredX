# ADR-0005: GridFS for document storage

## Status

Accepted

## Date

2026-12-08

## Context

Bank statements need durable storage, and no object store is in the mandated stack (blueprint ADR-005).

## Decision

Store document bytes in a MongoDB GridFS bucket behind a `FileStorage` interface in the documents module. Each file's metadata carries `organizationId`, `documentId` and `sha256`.

## Alternatives considered

- **Local volumes:** unsafe across pods.
- **S3-compatible object storage:** a new infrastructure component outside the stack.

## Advantages

No new infrastructure; replicated with MongoDB; covered by Mongo backups.

## Disadvantages

Inflates MongoDB storage and backup size.

## Risks

MongoDB becomes a storage bottleneck at scale.

## Consequences

- **Swappable:** the `FileStorage` interface allows a later move to object storage without touching callers.
- **Review:** storage volume is reviewed at Staff level.
- **Alerts:** a GridFS-full alert is in the failure-mode analysis.
- **Affected documents:** [07 Database architecture](../architecture/07-database-architecture.md), [Multi-tenancy](../architecture/multi-tenancy.md), [Failure-mode analysis](../architecture/failure-mode-analysis.md).

## Related requirements

FR-DOC-01, FR-DOC-02, NFR-PRIV-01.

## Related open decisions

None.
