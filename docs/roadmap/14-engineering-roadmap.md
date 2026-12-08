# 14 Engineering roadmap (A14)

This document lays out how CredX progresses through five engineering levels, each closed by a gate: the exact SDE-1 prompt sequence, the planned prompt groups for later levels, and the dependencies between levels.

- **Source:** derived from blueprint sections 12 and 13 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Gate mechanics:** in [Engineering gates](engineering-gates.md).
- **Progress:** recorded in [ENGINEERING_STATUS.md](../ENGINEERING_STATUS.md).

**What each level proves:**
- **SDE-1:** correctness.
- **SDE-2:** a complete product.
- **SDE-3:** reliability under failure and load.
- **Staff:** the system holds together.
- **Principal:** production readiness, with evidence.

Kafka, Kubernetes or ML do not raise the level by being present; only evidence does.

## Level overview

```mermaid
flowchart LR
    PA[Phase A docs] --> AA{{CX-A.07 Phase A audit}}
    AA --> S1[SDE-1 Foundation]
    S1 --> G1{Gate 1}
    G1 -- pass --> S2[SDE-2 Product]
    S2 --> G2{Gate 2}
    G2 -- pass --> S3[SDE-3 Senior]
    S3 --> G3{Gate 3}
    G3 -- pass --> ST[Staff]
    ST --> G4{Gate 4}
    G4 -- pass --> PR[Principal]
    PR --> G5{Gate 5}
```

The diagram shows the strict sequence: each level starts only after the previous gate passes. Phase A ends with its own audit.

| Gate | What must be demonstrated (summary; full criteria in [Engineering gates](engineering-gates.md)) |
|---|---|
| Gate 1 | The basic lending journey works through UI and API; isolation suite green; data persists across restarts; EMI golden tests green; CI green |
| Gate 2 | Decision workflow on real data paths; jobs survive a worker kill; audit chain verifies; RLS blocks an unscoped query |
| Gate 3 | Replay-safe events; reproducible PD model; measured load results; traces end to end |
| Gate 4 | Independent architecture review; restore drill meets RPO and RTO; every critical finding remediated |
| Gate 5 | Failure injection, fairness and SLO evidence; verified and designed-only capabilities kept apart |

## Capabilities by level

Added CX-A.R04, closing PA-F-04.
- **Levels:** taken from the [02 Feature specification](../product/02-feature-specification.md) coverage table.
- **SDE-1 prompts:** named exactly (CX-1.nn).
- **Later groups (C, D, E, F):** **tentative**, like the planned groups below, and refined when each level's prompts are written.

| Capability | Name | First level | Full level | Planned prompt groups |
|---|---|---|---|---|
| C01 | Organization onboarding and management | SDE-1 | SDE-2 | CX-1.06, CX-1.07, CX-1.08; C11 |
| C02 | Multi-tenant architecture | SDE-1 | SDE-2 | CX-1.05, CX-1.07, CX-1.13; C2 |
| C03 | Authentication and authorization | SDE-1 | Staff | CX-1.06, CX-1.08; C11; E4 |
| C04 | Role-based access control | SDE-1 | SDE-2 | CX-1.07; C11 (custom roles) |
| C05 | Borrower onboarding | SDE-1 | SDE-2 | CX-1.09; C3 |
| C06 | Borrower profile management | SDE-1 | Staff | CX-1.09; C3; E9 (data-subject requests) |
| C07 | Consent-based financial data collection | SDE-2 | Staff | C3; E9 (retention) |
| C08 | Financial document ingestion | SDE-1 | SDE-2 | CX-1.11; C1, C4 |
| C09 | Bank statement text extraction and processing | SDE-2 | SDE-3 | C4; D12 |
| C10 | Financial data normalization | SDE-2 | SDE-2 | C5 |
| C11 | Income and expense analysis | SDE-2 | SDE-2 | C6 |
| C12 | Cash flow analysis | SDE-2 | SDE-3 | C6; D8 (forecast) |
| C13 | Debt-to-income calculations | SDE-1 | SDE-2 | CX-1.12; C6 |
| C14 | Creditworthiness assessment | SDE-2 | SDE-3 | C8; D5, D6 |
| C15 | Credit risk scoring | SDE-2 | SDE-3 | C8; D5 |
| C16 | Probability of default estimation | SDE-3 | Principal | D4, D5, D6; F8, F9 |
| C17 | Loan eligibility assessment | SDE-1 | SDE-2 | CX-1.10; C8 |
| C18 | Loan application management | SDE-1 | SDE-2 | CX-1.10; C1 |
| C19 | Underwriting workflows | SDE-2 | SDE-2 | C9, C11 |
| C20 | Configurable lending policies | SDE-2 | Staff | C7; D (policy simulation); E (straight-through flag) |
| C21 | Approval and rejection workflows | SDE-2 | Staff | C9; E (straight-through flag) |
| C22 | Repayment behavior prediction | SDE-3 | SDE-3 | D8 |
| C23 | Loan portfolio monitoring | SDE-2 | SDE-3 | C10; D7, D9 |
| C24 | Early warning systems | SDE-3 | SDE-3 | D8, D9 |
| C25 | Customer risk segmentation | SDE-3 | SDE-3 | D8 |
| C26 | Financial analytics and reporting | SDE-1 | SDE-2 | CX-1.12; C11, C12 |
| C27 | Explainable credit decisions | SDE-2 | SDE-3 | C8, C12; D6 |
| C28 | Model performance monitoring | SDE-3 | Staff | D5, D10; E8 |
| C29 | Audit and compliance management | SDE-1 | Staff | CX-1.05; C2, C12; E9 |
| C30 | Enterprise administration | SDE-1 | Staff | CX-1.07; C11; E9 |

## SDE-1 prompt list (Phase B)

The scope and dependencies below are exactly as in the blueprint.

| Prompt | Scope (Phase B group) | Depends on |
|---|---|---|
| CX-1.01 | Monorepo, npm workspaces, ESLint/Prettier, root scripts, docs skeleton (B1) | — |
| CX-1.02 | Docker Compose: Postgres 16, Mongo 7, Redis 7, health checks, .env.example (B1) | 1.01 |
| CX-1.03 | API platform: config, logger, error model, envelope, request id, health, money helpers in packages/contracts (B3) | 1.02 |
| CX-1.04 | Web foundation: Vite, Tailwind, router, layouts, API client, UI kit, error boundary (B2) | 1.01 |
| CX-1.05 | Database foundation: knex, migration runner, core tables for organizations, users, memberships, roles, audit (B4) | 1.03 |
| CX-1.06 | Organization registration, login, refresh rotation, logout, lockout (B5) | 1.05 |
| CX-1.07 | Tenant context, authorize, roles and permissions, users and invitations (B5, B6) | 1.06 |
| CX-1.08 | Web auth flow, protected routes, organization and user screens (B5, B6) | 1.04, 1.07 |
| CX-1.09 | Borrower management end to end, with PAN encryption and blind index (B7) | 1.07, 1.08 |
| CX-1.10 | Loan products and loan applications end to end, state machine v1, history, If-Match (B8) | 1.09 |
| CX-1.11 | Document upload to GridFS and document metadata in Postgres (B8) | 1.09 |
| CX-1.12 | EMI, amortization and DTI calculators with golden tests; basic dashboard (B9) | 1.10 |
| CX-1.13 | Tenant-isolation suite, API journey test, GitHub Actions CI, docs (B10) | 1.10, 1.11, 1.12 |
| CX-1.A | SDE-1 audit (B11) | 1.13 |
| CX-1.R01… | Remediation prompts generated from audit findings (B12) | CX-1.A |

```mermaid
flowchart LR
    P101[CX-1.01 repo] --> P102[1.02 compose] --> P103[1.03 API platform] --> P105[1.05 DB] --> P106[1.06 auth] --> P107[1.07 tenancy + RBAC]
    P101 --> P104[1.04 web foundation]
    P104 --> P108[1.08 web auth]
    P107 --> P108
    P107 --> P109[1.09 borrowers]
    P108 --> P109
    P109 --> P110[1.10 applications]
    P109 --> P111[1.11 documents]
    P110 --> P112[1.12 calculations + dashboard]
    P110 --> P113[1.13 isolation + CI]
    P111 --> P113
    P112 --> P113
    P113 --> A1{{CX-1.A audit}}
    A1 -- findings --> R1[CX-1.R remediation] --> A1
    A1 -- pass --> G1((SDE-1 gate))
```

The graph reproduces the blueprint's SDE-1 dependency graph: the backend chain from repository to tenancy, the web foundation joining at web auth, the three feature prompts converging on the isolation and CI prompt, then the audit and remediation loop to the gate.

**Phase A documents each SDE-1 prompt must read:**
- CX-1.05 and CX-1.06: [07 Database architecture](../architecture/07-database-architecture.md) and [Authentication](../architecture/authentication.md).
- CX-1.07: [Authorization](../architecture/authorization.md) and [Multi-tenancy](../architecture/multi-tenancy.md).
- CX-1.09: [Privacy and consent](../security/privacy-and-consent.md) (encryption and keys).
- CX-1.12: [Financial data architecture](../architecture/financial-data-architecture.md).
- CX-1.13: [13 Testing strategy](../architecture/13-testing-strategy.md) (the "Contract" row, including the fallback if OD-17 item 1 is declined) and [12 Deployment architecture](../architecture/12-deployment-architecture.md).

## Planned prompt groups for later levels

**These are tentative, to be detailed after the previous gate.**
- **Deliverables:** come from blueprint section 12.
- **Mapping:** the mapping of deliverables to prompt groups is a planning proposal and will change when each level's prompts are written.
- **Prompt counts:** estimates (blueprint).

### SDE-2 (Phase C, groups C1–C12, about 14 prompts)

| Group | Planned scope (tentative) |
|---|---|
| C1 | Worker process, BullMQ platform, failed-jobs queue and alerts, per-tenant concurrency guard, idempotency keys |
| C2 | Row-level security and the hash-chained audit trail with its verification endpoint |
| C3 | Consent capture, revocation and checks; borrower onboarding wizard |
| C4 | Python intelligence service, internal API contracts, text-layer extraction with NO_TEXT_LAYER rejection |
| C5 | Transaction normalization and NLP categorization; recategorization |
| C6 | Financial profile build (immutable versions) |
| C7 | Lending policies: versioning, validation, publish |
| C8 | Scorecard assessment with knock-outs and reason codes |
| C9 | Underwriting queue, decisions, maker-checker, conditions, overrides, sanction offer |
| C10 | LMS booking and repayment ingestion (idempotent, HMAC-signed) |
| C11 | Notifications, MFA, password reset, reports and exports |
| C12 | Decision dossier, full dashboard, Playwright end-to-end tests (OD-06b) |
| CX-2.A, CX-2.Rxx | SDE-2 audit and remediation |

### SDE-3 (Phase D, groups D1–D12, about 14 prompts)

| Group | Planned scope (tentative) |
|---|---|
| D1 | Transactional outbox, Kafka in Compose (KRaft), outbox relay |
| D2 | Node consumers, processed_events, DLQs, schema versioning, replay test |
| D3 | Synthetic data generator with a versioned configuration |
| D4 | Feature pipeline with leakage guard and online and offline parity |
| D5 | PD baseline and XGBoost candidate, calibration, model registry |
| D6 | SHAP reason codes, inference records, synchronous scoring and POLICY_ONLY degraded mode |
| D7 | Batch rescoring round trip through Kafka |
| D8 | Repayment-miss prediction, risk segmentation, anomaly detection |
| D9 | DPD and delinquency buckets, early-warning signals |
| D10 | Drift monitoring (PSI) and review tasks |
| D11 | OpenTelemetry tracing, Prometheus metrics, dashboards (OD-06d) |
| D12 | k6 benchmarks for the NFR-PERF targets (OD-06c) and failure-recovery tests |
| CX-3.A, CX-3.Rxx | SDE-3 audit and remediation |

### Staff (Phase E, groups E1–E11, about 11 prompts)

| Group | Planned scope (tentative) |
|---|---|
| E1 | Independent architecture review document |
| E2 | Data consistency audit and data lineage |
| E3 | Tenant scaling plan and connection pooling |
| E4 | RS256 key rotation and the mTLS decision |
| E5 | Backup and restore drill against RPO and RTO |
| E6 | Capacity model checked against SDE-3 measurements |
| E7 | Kafka partitioning plan |
| E8 | Model approval workflow enforcement |
| E9 | Break-glass, retention enforcement and key rotation drills |
| E10 | ADR set review and update |
| E11 | Runbooks v1 |
| CX-4.A, CX-4.Rxx | Staff audit and remediation |

### Principal (Phase F, groups F1–F14, about 14 prompts)

| Group | Planned scope (tentative) |
|---|---|
| F1 | Evolution strategy |
| F2 | Transaction-integrity review |
| F3 | High-availability design |
| F4 | Failure injection: database |
| F5 | Failure injection: Redis, Kafka and Python |
| F6 | Threat-model review against the built system |
| F7 | Privacy architecture review |
| F8 | Model risk validation |
| F9 | Fairness validation report |
| F10 | SLOs with error budgets and alerting |
| F11 | Runbooks exercised |
| F12 | Cost-performance analysis |
| F13 | Production-readiness assessment (verified, partially verified, designed-only, aspirational) |
| F14 | Final evaluation |
| CX-5.A, CX-5.Rxx | Principal audit and remediation |

## Cross-level dependencies

| Later capability | Needs from earlier levels |
|---|---|
| SDE-2 consent and document processing | SDE-1 documents (GridFS, hash, status), borrowers, audit |
| SDE-2 financial profile | SDE-2 transactions, plus SDE-1 money and rounding helpers (no second money implementation) |
| SDE-2 assessment and underwriting | SDE-1 application state machine (extended, not rewritten), SDE-2 policies and profiles |
| SDE-2 RLS | SDE-1 composite foreign keys and AsyncLocalStorage tenant context |
| SDE-3 Kafka and outbox | SDE-2 BullMQ reliability patterns and idempotency keys; stable domain events identified at SDE-2 |
| SDE-3 ML scoring | SDE-2 assessment pipeline with a model slot; SDE-2 Python service; synthetic data generator |
| SDE-3 load tests | SDE-2 seed scripts able to create 100k applications |
| Staff disaster recovery and capacity planning | SDE-3 metrics and benchmarks (measured, not estimated) |
| Principal fairness, model risk and resilience work | Staff model governance, SDE-3 monitoring, runbooks |

**Decision point: OD-03 (Kafka timing).**
- **Option (a):** keeps Kafka at SDE-3 as planned above.
- **Option (b):** moves the Kafka Compose service and CI container into SDE-1 (CX-1.02 and CX-1.13), with no producers.
- **Option (c):** moves D1 (outbox and lifecycle producers) into SDE-2.

In every case the gate criteria for event delivery stay at Gate 3 unless the decision says otherwise. See [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md).

**Decision point: OD-17 (support packages).**

OD-17 is decided item by item, before the SDE-1 prompts that need each item:
- **CX-1.04 (web foundation):** needs the Vite React plugin and the Tailwind build integration.
- **CX-1.06 (auth):** needs refresh-cookie parsing, either a cookie package or a small internal helper.
- **CX-1.13 (CI and tests):** needs the Node JSON Schema validator (ajv) for OpenAPI contract tests. If it is declined, CX-1.13 uses the weaker Zod-based fallback in [13 Testing strategy](../architecture/13-testing-strategy.md).

Nothing is installed or approved by this paragraph.
