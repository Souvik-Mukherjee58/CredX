# CredX documentation

This is the index of every CredX document. The Phase A blueprint is the source of truth; every other document is derived from it and must not contradict it.

Run `node scripts/docs/check-docs.js` from the repository root after changing anything in `docs/`.

| Document | Purpose | Status |
|---|---|---|
| [blueprint/CredX-Phase-A-Blueprint.md](blueprint/CredX-Phase-A-Blueprint.md) | Approved Phase A product and architecture blueprint. Read-only source of truth. | Reviewed |
| [ENGINEERING_STATUS.md](ENGINEERING_STATUS.md) | Living status: prompt log, requirement coverage, open findings, accepted risks | Draft |
| [decisions/open-decisions.md](decisions/open-decisions.md) | Open decisions OD-01 to OD-17, awaiting the product owner | Draft |
| [adr/0000-template.md](adr/0000-template.md) | Template for architecture decision records | Draft |
| [adr/0001-modular-monolith-plus-python-service.md](adr/0001-modular-monolith-plus-python-service.md) | ADR-0001: Modular monolith plus one Python service | Draft |
| [adr/0002-shared-schema-multi-tenancy.md](adr/0002-shared-schema-multi-tenancy.md) | ADR-0002: Shared-schema multi-tenancy | Draft |
| [adr/0003-money-as-integer-minor-units.md](adr/0003-money-as-integer-minor-units.md) | ADR-0003: Money as integer minor units | Draft |
| [adr/0004-postgres-system-of-record-mongo-payloads.md](adr/0004-postgres-system-of-record-mongo-payloads.md) | ADR-0004: PostgreSQL system of record, MongoDB payloads | Draft |
| [adr/0005-gridfs-document-storage.md](adr/0005-gridfs-document-storage.md) | ADR-0005: GridFS document storage | Draft |
| [adr/0006-python-intelligence-service-over-http.md](adr/0006-python-intelligence-service-over-http.md) | ADR-0006: Python intelligence service over HTTP | Draft |
| [adr/0007-text-layer-pdf-and-csv-only.md](adr/0007-text-layer-pdf-and-csv-only.md) | ADR-0007: Text-layer PDF and CSV only | Draft |
| [adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md](adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md) | ADR-0008: BullMQ first, Kafka at SDE-3 via outbox | Draft |
| [adr/0009-humans-decide-models-recommend.md](adr/0009-humans-decide-models-recommend.md) | ADR-0009: Humans decide, models recommend | Draft |
| [adr/0010-kafka-roles-node-publishes-python-computes.md](adr/0010-kafka-roles-node-publishes-python-computes.md) | ADR-0010: Kafka roles: Node publishes, Python computes | Draft |
| [adr/0011-jwt-access-and-rotating-refresh-tokens.md](adr/0011-jwt-access-and-rotating-refresh-tokens.md) | ADR-0011: JWT access and rotating refresh tokens | Draft |
| [adr/0012-knex-query-builder-no-orm.md](adr/0012-knex-query-builder-no-orm.md) | ADR-0012: knex query builder, no ORM | Draft |
| [adr/0013-bcrypt-password-hashing.md](adr/0013-bcrypt-password-hashing.md) | ADR-0013: bcrypt password hashing instead of argon2id | Draft |
| [adr/0014-test-tooling-vitest-playwright.md](adr/0014-test-tooling-vitest-playwright.md) | ADR-0014: Vitest, ajv and Playwright as the test toolchain | Draft |
| [adr/0015-internal-helpers-for-unapproved-packages.md](adr/0015-internal-helpers-for-unapproved-packages.md) | ADR-0015: Internal helpers instead of packages outside the approved list | Draft |
| [adr/0016-quality-toolchain.md](adr/0016-quality-toolchain.md) | ADR-0016: Quality toolchain for the 2026-12-15 quality run | Draft |
| [adr/0018-baseline-pd-scorecard-on-application-features.md](adr/0018-baseline-pd-scorecard-on-application-features.md) | ADR-0018: Baseline PD scorecard on application and bureau-like features | Draft |
| [adr/0019-scorecard-served-in-node-from-exported-json.md](adr/0019-scorecard-served-in-node-from-exported-json.md) | ADR-0019: Scorecard served in Node from exported JSON | Draft |
| [adr/0020-outbox-relay-to-redis-streams-until-kafka.md](adr/0020-outbox-relay-to-redis-streams-until-kafka.md) | ADR-0020: Outbox relay publishes to Redis Streams until Kafka exists | Draft |
| [adr/0021-store-outages-return-503.md](adr/0021-store-outages-return-503.md) | ADR-0021: Store outages return 503 on business routes | Draft |
| [adr/0022-database-time-limits.md](adr/0022-database-time-limits.md) | ADR-0022: PostgreSQL work has time limits, set apart for the API and the worker | Draft |
| [glossary.md](glossary.md) | Domain glossary | Draft |
| [product/README.md](product/README.md) | Product documents folder index | Draft |
| [product/01-prd.md](product/01-prd.md) | A1 Product requirements document | Draft |
| [product/02-feature-specification.md](product/02-feature-specification.md) | A2 Feature specification, capabilities C01–C30 | Draft |
| [product/03-roles-and-workflows.md](product/03-roles-and-workflows.md) | A3 Personas, permission matrix, journeys J1–J9 | Draft |
| [product/04-requirements.md](product/04-requirements.md) | A4 Requirements catalogue (FR and NFR IDs) | Draft |
| [architecture/README.md](architecture/README.md) | Architecture documents folder index | Draft |
| [architecture/05-system-architecture.md](architecture/05-system-architecture.md) | A5 System architecture | Draft |
| [architecture/06-domain-model.md](architecture/06-domain-model.md) | A6 Domain model and state machines | Draft |
| [architecture/07-database-architecture.md](architecture/07-database-architecture.md) | A7 Database architecture | Draft |
| [architecture/financial-data-architecture.md](architecture/financial-data-architecture.md) | Financial data architecture (money, rounding, dates) | Draft |
| [architecture/08-api-architecture.md](architecture/08-api-architecture.md) | A8 API architecture | Draft |
| [architecture/data-processing-architecture.md](architecture/data-processing-architecture.md) | Data processing and BullMQ architecture | Draft |
| [architecture/09-ml-architecture.md](architecture/09-ml-architecture.md) | A9 ML architecture | Draft |
| [architecture/10-event-architecture.md](architecture/10-event-architecture.md) | A10 Event architecture (Kafka, SDE-3) | Draft |
| [architecture/11-security-architecture.md](architecture/11-security-architecture.md) | A11 Security architecture overview and controls catalogue | Draft |
| [architecture/authentication.md](architecture/authentication.md) | Authentication | Draft |
| [architecture/authorization.md](architecture/authorization.md) | Authorization and permission catalogue | Draft |
| [architecture/multi-tenancy.md](architecture/multi-tenancy.md) | Multi-tenancy and isolation | Draft |
| [security/threat-model.md](security/threat-model.md) | Threat model (STRIDE) | Draft |
| [security/privacy-and-consent.md](security/privacy-and-consent.md) | Privacy, consent, retention, keys, regulatory alignment notes | Draft |
| [architecture/12-deployment-architecture.md](architecture/12-deployment-architecture.md) | A12 Deployment architecture | Draft |
| [architecture/13-testing-strategy.md](architecture/13-testing-strategy.md) | A13 Testing strategy | Draft |
| [architecture/observability-strategy.md](architecture/observability-strategy.md) | Observability strategy | Draft |
| [architecture/failure-mode-analysis.md](architecture/failure-mode-analysis.md) | Failure-mode analysis | Draft |
| [architecture/dependency-register.md](architecture/dependency-register.md) | Dependency register | Draft |
| [operations/slo.md](operations/slo.md) | Service level objectives: queries over the exposed metrics and measured values | Draft |
| [operations/runbooks.md](operations/runbooks.md) | Runbooks for each SLO alert | Draft |
| [operations/capacity.md](operations/capacity.md) | Capacity note from the k6 load tests | Draft |
| [model-cards/0000-template.md](model-cards/0000-template.md) | Model card template | Draft |
| [model-cards/0001-credx-pd-scorecard.md](model-cards/0001-credx-pd-scorecard.md) | Model card: credx-pd-scorecard 1.1.0 (SYNTHETIC, CANDIDATE) | Draft |
| [api/openapi.v1.json](api/openapi.v1.json) | OpenAPI 3.1 draft for SDE-1 endpoints | Draft |
| [roadmap/README.md](roadmap/README.md) | Roadmap documents folder index | Draft |
| [roadmap/14-engineering-roadmap.md](roadmap/14-engineering-roadmap.md) | A14 Engineering roadmap | Draft |
| [roadmap/engineering-gates.md](roadmap/engineering-gates.md) | Engineering gates and evidence format | Draft |
| [evidence/phase-a/audit-report.md](evidence/phase-a/audit-report.md) | CX-A.07 Phase A audit report and gate verdict, round 3 (FAIL) | Draft |
| [evidence/phase-a/traceability-matrix.md](evidence/phase-a/traceability-matrix.md) | Phase A traceability matrix, one row per FR and NFR ID | Draft |
| [evidence/phase-a/remediation-prompts.md](evidence/phase-a/remediation-prompts.md) | Round-3 remediation prompts CX-A.R07 (required) and CX-A.R08 (recommended) | Draft |
| [evidence/phase-a/command-output.txt](evidence/phase-a/command-output.txt) | Raw output of every CX-A.07 verification command | Draft |
| [evidence/phase-a/audit-report-round-1.md](evidence/phase-a/audit-report-round-1.md) | CX-A.07 round-1 audit report (archived; the current audit-report.md is round 3) | Draft |
| [evidence/phase-a/traceability-matrix-round-1.md](evidence/phase-a/traceability-matrix-round-1.md) | Round-1 traceability matrix (archived) | Draft |
| [evidence/phase-a/remediation-prompts-round-1.md](evidence/phase-a/remediation-prompts-round-1.md) | Round-1 remediation prompts CX-A.R01 to CX-A.R04 (archived) | Draft |
| [evidence/phase-a/command-output-round-1.txt](evidence/phase-a/command-output-round-1.txt) | Round-1 raw command output (archived) | Draft |
| [evidence/phase-a/audit-report-round-2.md](evidence/phase-a/audit-report-round-2.md) | CX-A.07 round-2 audit report (archived) | Draft |
| [evidence/phase-a/traceability-matrix-round-2.md](evidence/phase-a/traceability-matrix-round-2.md) | Round-2 traceability matrix (archived) | Draft |
| [evidence/phase-a/remediation-prompts-round-2.md](evidence/phase-a/remediation-prompts-round-2.md) | Round-2 remediation prompts CX-A.R05 and CX-A.R06 (archived) | Draft |
| [evidence/phase-a/command-output-round-2.txt](evidence/phase-a/command-output-round-2.txt) | Round-2 raw command output (archived) | Draft |
| [evidence/phase-a/remediation/CX-A.R01-verification.txt](evidence/phase-a/remediation/CX-A.R01-verification.txt) | CX-A.R01 verification output | Draft |
| [evidence/phase-a/remediation/CX-A.R02-verification.txt](evidence/phase-a/remediation/CX-A.R02-verification.txt) | CX-A.R02 verification output | Draft |
| [evidence/phase-a/remediation/CX-A.R03-verification.txt](evidence/phase-a/remediation/CX-A.R03-verification.txt) | CX-A.R03 verification output | Draft |
| [evidence/phase-a/remediation/CX-A.R04-before.txt](evidence/phase-a/remediation/CX-A.R04-before.txt) | CX-A.R04 output captured before its changes | Draft |
| [evidence/phase-a/remediation/CX-A.R04-verification.txt](evidence/phase-a/remediation/CX-A.R04-verification.txt) | CX-A.R04 verification output | Draft |
| [evidence/phase-a/remediation/CX-A.R05-verification.txt](evidence/phase-a/remediation/CX-A.R05-verification.txt) | CX-A.R05 verification output | Draft |
| [evidence/phase-a/remediation/CX-A.R06-verification.txt](evidence/phase-a/remediation/CX-A.R06-verification.txt) | CX-A.R06 verification output | Draft |
| [evidence/phase-1/README.md](evidence/phase-1/README.md) | Quality run Phase 1 (SDE-1) gate evidence | Draft |
| [quality/baseline.md](quality/baseline.md) | Phase 0 quality baseline: measured size, tests, coverage, type escapes, structure, findings, CI | Draft |
| [../scripts/docs/README.md](../scripts/docs/README.md) | How to run the docs checker and what each check means | Draft |

## Phase A deliverables A1 to A14

The master prompt's deliverable list, mapped to files (added 2026-12-15, closes PA-F-21).

| Deliverable | Title | File |
|---|---|---|
| A1 | Product requirements | [product/01-prd.md](product/01-prd.md) |
| A2 | Feature specification | [product/02-feature-specification.md](product/02-feature-specification.md) |
| A3 | Roles and workflows | [product/03-roles-and-workflows.md](product/03-roles-and-workflows.md) |
| A4 | Requirements catalogue | [product/04-requirements.md](product/04-requirements.md) |
| A5 | System architecture | [architecture/05-system-architecture.md](architecture/05-system-architecture.md) |
| A6 | Domain model | [architecture/06-domain-model.md](architecture/06-domain-model.md) |
| A7 | Database architecture | [architecture/07-database-architecture.md](architecture/07-database-architecture.md) |
| A8 | API architecture | [architecture/08-api-architecture.md](architecture/08-api-architecture.md) |
| A9 | ML architecture | [architecture/09-ml-architecture.md](architecture/09-ml-architecture.md) |
| A10 | Event architecture | [architecture/10-event-architecture.md](architecture/10-event-architecture.md) |
| A11 | Security architecture | [architecture/11-security-architecture.md](architecture/11-security-architecture.md) |
| A12 | Deployment architecture | [architecture/12-deployment-architecture.md](architecture/12-deployment-architecture.md) |
| A13 | Testing strategy | [architecture/13-testing-strategy.md](architecture/13-testing-strategy.md) |
| A14 | Engineering roadmap | [roadmap/14-engineering-roadmap.md](roadmap/14-engineering-roadmap.md) |

**Status values:** "Draft" means written but not yet reviewed by the product owner. "Reviewed" means approved by the product owner.
