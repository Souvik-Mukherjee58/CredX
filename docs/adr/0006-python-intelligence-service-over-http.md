# ADR-0006: Python intelligence service over HTTP (proposed: FastAPI)

## Status

Proposed (pending OD-01)

## Date

2026-12-08

## Context

Extraction, NLP and ML are Python-only, and the Node side needs synchronous scoring for one application at a time (blueprint ADR-006).

## Decision

- **Service:** a small internal HTTP service built with FastAPI and uvicorn (Proposed, OD-01), reachable only inside the cluster with a service token.
- **Callers:** Node workers call it at SDE-2, and the assessment flow at SDE-3.
- **Batch rescoring:** moves to Kafka at SDE-3 ([ADR-0010](0010-kafka-roles-node-publishes-python-computes.md)).
- **Statelessness:** the service never connects to a CredX database.

## Alternatives considered

- **Child-process calls from Node:** weak contract and isolation.
- **Kafka-only request and reply:** wrong tool for an interactive request.
- **Flask:** a viable alternative under OD-01.

## Advantages

A clear contract (JSON Schema files in `contracts/`), independent scaling of CPU-heavy work.

## Disadvantages

Adds a dependency outside the mandated list, and a network hop.

## Risks

A Python outage blocks assessment.

## Consequences

- **Failure handling:** timeouts (extract 60 s, classify 10 s, score 2 s) and a circuit breaker.
- **Degraded mode:** an assessment can complete as POLICY_ONLY ("policy only, model unavailable") and is flagged for review.
- **Affected documents:** [08 API architecture](../architecture/08-api-architecture.md), [09 ML architecture](../architecture/09-ml-architecture.md), [Failure-mode analysis](../architecture/failure-mode-analysis.md), [12 Deployment architecture](../architecture/12-deployment-architecture.md).

## Related requirements

FR-ASM-02, FR-DOC-03, NFR-PERF-03, NFR-SEC-10.

## Related open decisions

OD-01 (Python HTTP framework).
