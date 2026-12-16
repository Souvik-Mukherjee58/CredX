# Dependency register

This is the single list of every package, runtime and tool CredX may use. It extends the blueprint's register (section 11) with items named in later Phase A documents.

- **Approval rule:** a dependency is approved before its first use. Anything not listed needs an ADR or an open decision.
- **Proposed items:** stay unused until their open decision in [open-decisions.md](../decisions/open-decisions.md) is Decided.
- **Licences:** every licence is checked when the package is first installed, and recorded here then.
- **Related documents:** [12 Deployment architecture](12-deployment-architecture.md), [13 Testing strategy](13-testing-strategy.md), [Observability strategy](observability-strategy.md), ADR-0001 to ADR-0012 in [docs/adr](../adr/0000-template.md).

**Status values:**
- **Mandated:** required by the master prompt's stack.
- **Approved support:** approved by the blueprint as a supporting library.
- **Proposed ODx:** waiting for the open decision.
- **Built in:** part of a runtime already in use; adds no dependency.

## Runtimes and platforms

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| Node.js (20 or later, LTS) | Node | API and worker runtime | Mandated | SDE-1 | To be checked when first installed | JavaScript-only backend |
| Python 3.12 | Python | Intelligence service runtime | Mandated | SDE-2 | To be checked when first installed | ML and NLP libraries |
| PostgreSQL 16 | Data | System of record (`citext` extension built in) | Mandated | SDE-1 | To be checked when first installed | ADR-0004 |
| MongoDB 7 | Data | GridFS files and payloads | Mandated | SDE-1 | To be checked when first installed | ADR-0004, ADR-0005 |
| Redis 7 | Data | BullMQ, rate limits, caches | Mandated | SDE-1 | To be checked when first installed | ADR-0008 |
| Kafka (KRaft mode) | Data | Facts between Node and Python | Mandated | SDE-3 (OD-03) | To be checked when first installed | ADR-0008, ADR-0010 |
| nginx | Web container | Serves the static SPA build | Approved support (blueprint section 5) | SDE-1 | To be checked when first installed | Static file serving with headers |
| Docker and Docker Compose | Delivery | Images and local stack | Mandated | SDE-1 | To be checked when first installed | [12 Deployment architecture](12-deployment-architecture.md) |
| Kubernetes with kustomize (through `kubectl -k`) | Delivery | Runtime platform | Mandated | SDE-1 design, used from staging | To be checked when first installed | Built into kubectl; no separate tool |
| GitHub Actions and GitHub Container Registry | Delivery | CI, CD and image registry | Mandated | SDE-1 | To be checked when first installed | Actions pinned to commit SHAs |
| Cluster add-ons: ingress controller, TLS certificate management, metrics adapter for queue-depth autoscaling, image scanner | Delivery | Needed by the Kubernetes design | Proposed OD-16 | Staging and Staff | To be checked when chosen | Not in the mandated stack; chosen by the cluster platform decision |

## Node packages (API, worker, shared contracts)

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| express | Node | HTTP server | Mandated | SDE-1 | To be checked when first installed | Modular monolith (ADR-0001) |
| helmet, cors | Node | Security headers, CORS | Approved support | SDE-1 | To be checked when first installed | [11 Security architecture](11-security-architecture.md) |
| pino, pino-http | Node | Structured logging with redaction | Approved support | SDE-1 | To be checked when first installed | NFR-SEC-11, NFR-OBS-01 |
| pg, knex | Node | Postgres driver, query builder and migrations (no ORM) | Approved support | SDE-1 | To be checked when first installed | ADR-0012 |
| mongodb (official driver) | Node | Mongo and GridFS | Approved support | SDE-1 | To be checked when first installed | ADR-0005 |
| ioredis | Node | Redis client | Mandated | SDE-1 | To be checked when first installed | Rate limits, caches |
| bullmq | Node | Job queues | Mandated | SDE-2 | To be checked when first installed | ADR-0008 |
| express-rate-limit, rate-limit-redis | Node | Redis-backed rate limiting | Approved support | SDE-1 | To be checked when first installed | SC-02, SC-28 |
| zod | Node, web | Validation on both sides | Mandated | SDE-1 | To be checked when first installed | Shared contracts |
| argon2 | Node | Password hashing (argon2id) | Approved support | SDE-1 | To be checked when first installed | ADR-0011, NFR-SEC-03 |
| jsonwebtoken | Node | Access tokens | Approved support | SDE-1 | To be checked when first installed | ADR-0011 |
| decimal.js | Node, web | Exact money maths | Approved support | SDE-1 | To be checked when first installed | ADR-0003 |
| uuid | Node | UUIDv7 ids | Approved support | SDE-1 | To be checked when first installed | 07 conventions |
| multer | Node | Multipart uploads streamed to GridFS | Approved support | SDE-1 | To be checked when first installed | FR-DOC-01 |
| kafkajs | Node | Kafka producer and consumers | Mandated | SDE-3 | To be checked when first installed | ADR-0010 |
| crypto (AES-256-GCM, HMAC, HKDF, TOTP) | Node | Field encryption, blind indexes, MFA | Built in | SDE-1 | Node licence | [Privacy and consent](../security/privacy-and-consent.md) |
| eslint-plugin-boundaries | Node | Module-boundary lint | Proposed OD-06g | SDE-1 | To be checked when first installed | ADR-0001 |
| ajv (JSON Schema validator for Node contract tests) | Node | Validate API responses against the OpenAPI document in Jest (SDE-1); later Python and Kafka contracts (SDE-2, SDE-3) | Proposed OD-17 (validator decided on its own, before CX-1.13) | SDE-1 | To be checked when first installed | Zod cannot validate JSON Schema or OpenAPI files; SDE-1 contract tests need a validator (CX-A.R02, PA-F-03) |
| Cookie parsing for the refresh cookie | Node | Read `credx_refresh` | Proposed OD-17 (or a small internal helper with no package) | SDE-1 | To be checked when first installed | Express does not parse cookies itself |
| prom-client, OpenTelemetry SDK for Node | Node | Metrics and tracing | Proposed OD-06d | SDE-3 | To be checked when first installed | [Observability strategy](observability-strategy.md) |

## Web packages

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| react, react-dom, vite | Web | SPA and build | Mandated | SDE-1 | To be checked when first installed | JavaScript only (.js and .jsx) |
| @tanstack/react-query, react-router, react-hook-form, @hookform/resolvers, tailwindcss | Web | Data fetching, routing, forms, styling | Mandated | SDE-1 | To be checked when first installed | Blueprint register |
| Vite React plugin and Tailwind build integration | Web | Build support required by mandated tools | Proposed OD-17 | SDE-1 | To be checked when first installed | Implied by Vite and Tailwind |
| recharts | Web | Dashboard charts | Proposed OD-06a | SDE-2 | To be checked when first installed | FR-RPT-01 full dashboard |

## Test and quality packages

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| jest, supertest | Node | Unit, integration and API tests | Mandated plus support | SDE-1 | To be checked when first installed | [13 Testing strategy](13-testing-strategy.md) |
| eslint, prettier | Node | Lint and format | Mandated plus support | SDE-1 | To be checked when first installed | NFR-MNT-01 |
| @testing-library/react, jest-axe | Web | Component and accessibility tests | Approved support | SDE-1 | To be checked when first installed | NFR-ACC-01 |
| pytest | Python | Python tests | Mandated | SDE-2 | To be checked when first installed | ML and extraction tests |
| jsonschema (Python contract tests) | Python | Validate contracts in Pytest | Proposed OD-17 | SDE-2 | To be checked when first installed | Contract tests on both sides |
| Playwright | Node | Browser end-to-end tests | Proposed OD-06b | SDE-2 | To be checked when first installed | Gate UI walkthroughs |
| k6 | Load tool | Load tests in JavaScript scripts | Proposed OD-06c | SDE-3 | To be checked when first installed | NFR-PERF-01 to NFR-PERF-04 |
| gitleaks | CI | Secret scanning | Proposed OD-06e | SDE-1 | To be checked when first installed | NFR-SEC-02 |
| pip-audit | CI | Python dependency audit | Proposed OD-06f | SDE-2 | To be checked when first installed | NFR-SEC-05 |
| npm audit | CI | Node dependency audit | Built in (npm) | SDE-1 | npm licence | NFR-SEC-05 |

## Python packages (intelligence service)

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| numpy, pandas, scikit-learn, xgboost, torch, shap, spacy, nltk, transformers | Python | ML and NLP (discriminative models only) | Mandated | SDE-2 / SDE-3 | To be checked when first installed | [09 ML architecture](09-ml-architecture.md) |
| FastAPI and uvicorn | Python | HTTP API of the intelligence service | Proposed OD-01 | SDE-2 | To be checked when first installed | ADR-0006 |
| pdfplumber | Python | Text and table extraction from text-layer PDFs | Proposed OD-02 | SDE-2 | To be checked when first installed | ADR-0007 |
| confluent-kafka | Python | Kafka consumer and producer | Proposed OD-04 | SDE-3 | To be checked when first installed | ADR-0010 |
| csv, tomllib, hashlib, decimal | Python | CSV parsing, configuration, hashing, money | Built in | SDE-2 | Python licence | No new dependency |

## Quality toolchain (ADR-0016)

Proposed by [ADR-0016](../adr/0016-quality-toolchain.md) on 2026-12-15; each version is the newest release published on or before 2026-12-01.

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| madge 8.0.0 | Node (dev) | Import-cycle gate | Proposed ADR-0016 | SDE-1 | MIT | ADR-0016 |
| dependency-cruiser 18.9.0 | Node (dev) | Layer and module-boundary rules | Proposed ADR-0016 | SDE-1 | MIT | ADR-0016, ADR-0001 |
| jscpd 5.4.3 | Node (dev) | Duplication gate | Proposed ADR-0016 | SDE-1 | MIT | ADR-0016 |
| fast-check 4.11.0 | Node (dev) | Property-based tests | Proposed ADR-0016 | SDE-2 | MIT | NFR-FIN-02 |
| @stryker-mutator/core, @stryker-mutator/vitest-runner 10.1.1 | Node (dev) | Mutation testing | Proposed ADR-0016 | SDE-2 | Apache-2.0 | ADR-0016 |
| react-hook-form 7.92.0, @hookform/resolvers 7.0.10 | Web | Forms with the shared Zod schemas | Mandated (this register); installed by ADR-0016 | SDE-1 | MIT | Blueprint register |
| @testing-library/react 16.3.3 | Web (dev) | Component tests | Approved support; installed by ADR-0016 | SDE-1 | MIT | NFR-ACC-01 |
| @testing-library/user-event 14.6.13, @testing-library/jest-dom 8.0.0, jsdom 31.0.1, msw 3.0.8 | Web (dev) | Component tests with mocked HTTP | Proposed ADR-0016 | SDE-1 | MIT | ADR-0016 |
| prom-client 15.1.3 | Node | `/metrics`: RED per route, outbox depth and lag, model drift | Proposed ADR-0016 (OD-06d) | SDE-2 | Apache-2.0 | ADR-0016 |
| k6 2.4.0 (image `grafana/k6:2.4.0`, pinned by digest in `scripts/quality/load.js`; published 2026-11-12) | Container (CI tool, not shipped) | Load tests in `load-tests/` | Proposed ADR-0016 (OD-06c) | SDE-2 | AGPL-3.0 (run as a separate tool, never linked or distributed) | NFR-PERF-01 |
| numpy 2.5.5, pandas 3.1.2, scikit-learn 1.9.1 (`intelligence/requirements.txt`) | Python (training only, never at API runtime) | Synthetic data, WoE scorecard, gradient-boosting challenger, metrics | Mandated (this register); versions pinned by ADR-0016 | SDE-3 | BSD-3-Clause (numpy also bundles 0BSD, MIT, Zlib, CC0-1.0 parts) | ADR-0018 |
| pytest 9.2.0 | Python (dev) | Tests of `intelligence/` | Mandated (this register) | SDE-3 | MIT | ADR-0016 |
| ruff 0.17.6, mypy 2.4.1 | Python (dev) | Lint and strict type checks of `intelligence/` | Proposed ADR-0016 | SDE-3 | MIT | ADR-0016 |
| mutmut 3.9.0 | Python (dev) | Mutation testing with the CI floor (`intelligence/tools/mutation_floor.py`) | Proposed ADR-0016 | SDE-3 | BSD-3-Clause | ADR-0016 |
| Image `python:3.13.1-slim-bookworm@sha256:031ebf3cde9f3719d2db385233bcb18df5162038e9cda20e64e08f49f4b47a2f` (pinned by digest in `.github/workflows/ci.yml`) | Container (CI and local mutmut runs only) | Runs the `ml` CI job; mutmut does not run on Windows | Proposed ADR-0016 | SDE-3 | Python Software Foundation License (image contents: Debian packages under their own licences) | ADR-0016 |

## Observability services

| Package | Runtime | Purpose | Status | Level | Licence | Justification |
|---|---|---|---|---|---|---|
| Prometheus, Grafana, Tempo or Jaeger | Services | Metrics storage, dashboards, trace storage | Proposed OD-06d | SDE-3 | To be checked when first installed | [Observability strategy](observability-strategy.md) |
| Email provider (library or service) | Service | Email notifications and password reset | Proposed OD-15 | SDE-2 | To be checked when chosen | FR-NOT-01, FR-IAM-10 |
