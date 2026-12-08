# ADR-0001: Modular monolith plus one Python service

## Status

Accepted

## Date

2026-12-08

## Context

CredX is built by one team for an unproven product, with strong consistency needs across applications, assessments and audit: an audit event must commit in the same transaction as the change it records. Extraction, NLP and ML need Python libraries; everything else is JavaScript (blueprint ADR-001).

## Decision

One Express codebase in JavaScript, run as two processes from one image: the API (`src/server.js`) and the BullMQ worker (`src/worker.js`). Strict module boundaries are enforced by lint. Python is a separate service because it is a different runtime, not because of scale. No microservices.

## Alternatives considered

- **Microservices per domain:** distributed transactions and operational cost for one team; rejected.
- **A Node-only stack that shells out to Python scripts:** no stable contract, poor isolation, hard to scale CPU-heavy work; rejected.

## Advantages

Single-transaction consistency; simple deployment; cheap refactoring of module boundaries.

## Disadvantages

One deployable scales as a unit; boundary discipline depends on lint rules and review.

## Risks

Modules erode into a big ball of mud.

## Consequences

- **Boundary lint:** runs in CI from SDE-1 (eslint-plugin-boundaries, Proposed OD-06g, or a custom rule).
- **Import cycles:** an import-cycle check fails the build.
- **Extraction:** candidates for separate deployment are evaluated only with measurements, against the criteria in [05 System architecture](../architecture/05-system-architecture.md) (Staff).
- **Affected documents:** [05 System architecture](../architecture/05-system-architecture.md), [06 Domain model](../architecture/06-domain-model.md), [12 Deployment architecture](../architecture/12-deployment-architecture.md).

## Related requirements

NFR-MNT-01, NFR-FIN-07, NFR-AUD-01.

## Related open decisions

OD-06g (boundary lint plugin).
