# 05 System architecture (A5)

This document describes the runtime shape of CredX: what runs where, how the parts talk, and how module boundaries are kept.

- **Source:** derived from blueprint sections 2, 5 and 11 and ADR-001, ADR-006 and ADR-008 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [06 Domain model](06-domain-model.md), [07 Database architecture](07-database-architecture.md), [Financial data architecture](financial-data-architecture.md), [08 API architecture](08-api-architecture.md).
- **Requirements:** in [04 Requirements](../product/04-requirements.md).

**Summary:**
- CredX is one Node.js modular monolith, written in JavaScript only, deployed as two processes (API and worker), plus one internal Python intelligence service.
- Only the Node processes write to the databases. Python receives data, computes and returns results, which keeps every write tenant-scoped and transactional in one place.
- Not used: no microservices, no CQRS and no event sourcing.

## System context

```mermaid
flowchart LR
    staff["Lender staff<br/>analysts, underwriters, risk, audit, admins"]
    ops["CredX platform operators<br/>PLATFORM_ADMIN"]
    credx(["CredX platform"])
    lms["Lender LMS<br/>external system"]
    email["Email provider<br/>proposed, SDE-2"]
    bureau["Credit bureau providers<br/>NOT integrated"]
    aa["Account Aggregator providers<br/>NOT integrated"]
    staff -- "HTTPS, browser SPA" --> credx
    ops -- "HTTPS, tenant lifecycle only" --> credx
    lms -- "HMAC-signed HTTPS events and CSV, SDE-2" --> credx
    credx -- "SMTP or HTTPS API, notifications, SDE-2" --> email
    credx -. "provider interface only, sandbox fixtures in dev and test" .-> bureau
    credx -. "provider interface only, sandbox fixtures in dev and test" .-> aa
```

The context diagram shows CredX used by lender staff and platform operators, receiving loan facts from the lender's LMS, and sending email through a proposed provider. Bureau and Account Aggregator providers sit behind interfaces and are not integrated (OD-09).

The email provider is not chosen. Its library or service is Proposed and needs its own open decision before SDE-2 (FR-NOT-01 covers in-app notifications; email is the second channel).

## Container view

```mermaid
flowchart TB
    web["Web app<br/>React + Vite static files, nginx"]
    lms["Lender LMS"]
    ing["Ingress<br/>TLS termination, routes /api/v1"]
    subgraph mono["Node.js modular monolith - one image, two entry points"]
        api["API process<br/>src/server.js, Express"]
        wrk["Worker process<br/>src/worker.js, BullMQ"]
    end
    py["Intelligence service<br/>Python, FastAPI proposed OD-01"]
    pg[("PostgreSQL<br/>system of record")]
    mg[("MongoDB<br/>GridFS files, payloads")]
    rd[("Redis<br/>queues, cache, rate limits")]
    kf[("Kafka<br/>SDE-3 only")]
    web -- "HTTPS JSON, bearer JWT" --> ing
    lms -- "HTTPS, HMAC-signed events" --> ing
    ing -- "HTTP, all /api/v1 routes" --> api
    api -- "SQL over TCP, reads and writes" --> pg
    api -- "Mongo wire, upload streams and payload reads" --> mg
    api -- "RESP, enqueue jobs, rate limits, permission cache" --> rd
    wrk -- "RESP, consume jobs" --> rd
    wrk -- "SQL, job results" --> pg
    wrk -- "Mongo wire, extraction and analysis payloads" --> mg
    wrk -- "internal HTTP, service token, extract, classify, score" --> py
    wrk -. "Kafka protocol, outbox relay publishes facts, SDE-3" .-> kf
```

The container diagram shows the two Node processes sharing one codebase and image, with only they reaching the data stores. The worker alone calls the Python service. Kafka (dashed) arrives at SDE-3 through the outbox relay.

| Container | Runs as | Introduced | Writes to |
|---|---|---|---|
| Web app | Static files served by nginx | SDE-1 | nothing (calls the API) |
| API process | `node src/server.js`, Kubernetes Deployment | SDE-1 | PostgreSQL, MongoDB (uploads), Redis |
| Worker process | `node src/worker.js`, separate Deployment, same image | SDE-2 | PostgreSQL, MongoDB, Redis, Kafka (SDE-3) |
| Intelligence service | FastAPI and uvicorn (Proposed, OD-01), CPU-only | SDE-2 | nothing; its model artifacts are read-only files |
| PostgreSQL 16 | Compose service; StatefulSet or managed service in production (Staff decision) | SDE-1 | — |
| MongoDB 7 | Compose service; replica set in production | SDE-1 | — |
| Redis 7 | Compose service with AOF persistence, `maxmemory-policy noeviction` | SDE-1 | — |
| Kafka | Compose service in KRaft mode; 3 brokers in production | SDE-3 (OD-03 open) | — |

## Process model

Both Node processes are built from one Docker image and one `apps/api` codebase. They differ only in entry point and in the work they register.

| Concern | API process (`src/server.js`) | Worker process (`src/worker.js`) | Why |
|---|---|---|---|
| HTTP routes and middleware | Yes | No (health endpoint only) | Keeps request latency independent of slow jobs. |
| Short, bounded writes (create borrower, submit application) | Yes, in one Postgres transaction with the audit event | No | The user waits for the result and needs it to be consistent. |
| Document upload streaming to GridFS | Yes | No | The stream is part of the request. |
| Document processing, statement parsing, profile build (SDE-2) | Enqueue only | Yes | Minutes of CPU and I/O; must survive crashes (NFR-REL-02). |
| Assessment run (SDE-2) | Enqueue on submit | Yes | Calls Python and may retry. |
| Scheduled jobs: DPD, drift, orphan sweeper, retention (SDE-2 and later) | No | Yes (BullMQ repeatable jobs) | One place for time-based work. |
| Notifications, report generation (SDE-2) | Enqueue | Yes | Asynchronous by nature. |
| Outbox relay to Kafka (SDE-3) | No | Yes | Publishes committed facts. |

**Rules:**
- **Shared code:** the API and worker processes share module services. A worker job calls the same service function an HTTP controller would; there is no second implementation.
- **No HTTP context in workers:** a worker job carries `{ orgId, userId (initiator), requestId, traceContext }` in its job data and opens the same AsyncLocalStorage tenant context before calling a service.
- **SDE-1:** has no worker deployment (blueprint section 5). `src/worker.js` may exist as a stub, but no queue is consumed until SDE-2.

## Interactions

**Rule: jobs go to BullMQ, facts go to Kafka.**
- **A job** means "do this once". It has a single consumer, is retried, and ends in a dead-letter queue.
- **A fact** means "this happened". It may have many consumers and is replayable from the log.
- **No dual writes:** nothing is ever written to the database and to Kafka directly. Facts go through the transactional outbox (ADR-008).

| Interaction | Sync or async | Mechanism | Why |
|---|---|---|---|
| Browser to API | Sync | HTTPS JSON | Interactive staff work. |
| LMS to API (booking, repayment) | Sync accept, idempotent | HTTPS with HMAC signature | The LMS needs an immediate accept or reject; replays are safe (FR-PF-01). |
| API to PostgreSQL | Sync | SQL (knex query builder, no ORM) | System of record, in one transaction per aggregate change (NFR-FIN-07). |
| API to MongoDB (GridFS upload) | Sync | Mongo driver streams | Upload bytes are written before the Postgres row (ADR-004). |
| API to worker: process document, run assessment, build profile, send notification, generate report | Async | BullMQ job | Slow, retryable, single consumer: a job. |
| Worker to intelligence service | Sync within the job | Internal HTTP with service token | Request and response with timeouts; the job provides the retry (ADR-006). |
| Scheduled DPD, drift and sweeper runs | Async | BullMQ repeatable jobs | Time-triggered jobs. |
| Loan, repayment and risk facts to other consumers (SDE-3) | Async | Transactional outbox, then Kafka | Facts with many consumers and replay (NFR-REL-03). |
| Batch rescoring (SDE-3) | Async | Kafka (per ADR-006), with progress in Postgres | Large fan-out; replayable. |

## Module boundaries

CredX has 16 domain modules plus `reporting` (no owned writes) inside `apps/api/src/modules/`, and the separate Python `intelligence` service. The [06 Domain model](06-domain-model.md) lists each module's public functions.

1. **Facade only.** A module's `index.js` exports its service (and, where needed, a read-only query service). Nothing else is importable from outside the module.
2. **No cross-module repository or model imports.** Importing another module's `*.repository.js`, `*.model.js` or internal files is a lint error. The lint rule is eslint-plugin-boundaries (Proposed, OD-06g) or a custom ESLint rule, run in CI from SDE-1 (NFR-MNT-01).
3. **Each table has one writing module.** Other modules call the owner's service and never query its tables directly. `reporting` reads through query services, and from SDE-3 through read tables it rebuilds from events.
4. **The owning module orchestrates cross-module workflows.** For example, `loan-applications` orchestrates submit-then-assess. When several modules must write in one transaction (FR-IAM-01 registration), the orchestrator opens the knex transaction and passes it as an explicit `tx` argument. A called module never opens or commits a transaction it was given.
5. **No import cycles.** Where a lower module needs a check from a higher one (borrowers must not delete a borrower with an active application), the higher module registers a guard with the lower one at start-up (`borrowers.registerDeletionGuard(fn)`). An import-cycle check (part of the boundary lint, or a small script using Node built-ins) fails CI on any cycle between modules.
6. **Side effects in other modules happen asynchronously** through BullMQ jobs, and from SDE-3 through outbox events. Synchronous cross-module calls are limited to reads, guards and same-transaction writes the orchestrator owns.
7. **`audit` is a leaf.** Every module calls `audit.record(event, tx)` and audit imports no other module.

## Separate-deployment criteria

No extraction is planned. A module may be proposed for separate deployment only with an ADR that shows at least one of these triggers, measured rather than estimated:

| Trigger | Measured how | Example threshold (target to confirm at Staff level) |
|---|---|---|
| Sustained CPU or memory contention that hurts API latency | SDE-3 load tests and production RED metrics (NFR-OBS-01) | API p95 above the NFR-PERF-01 target for more than 7 consecutive days, attributable to one module's work |
| A different availability or scaling target | SLOs at Staff level (NFR-REL-01) | One module needs 99.9% while the rest runs at 99.5% |
| A security or regulatory boundary | Threat-model review (Principal level) | A module must run in a separate network zone or with separate credentials |
| A different release cadence that blocks other teams | Deployment frequency and change-failure metrics | Repeated release blocking recorded over a quarter |
| A different runtime | Not applicable inside Node | Already the reason the intelligence service is separate (ADR-001) |

Extraction would still keep Postgres as the system of record per module and must not introduce dual writes.

## Related ADRs

- [ADR-0001](../adr/0001-modular-monolith-plus-python-service.md): Modular monolith plus one Python service
- [ADR-0006](../adr/0006-python-intelligence-service-over-http.md): Python intelligence service over HTTP
- [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md): BullMQ first, Kafka at SDE-3 via outbox
- [ADR-0010](../adr/0010-kafka-roles-node-publishes-python-computes.md): Kafka roles: Node publishes, Python computes
