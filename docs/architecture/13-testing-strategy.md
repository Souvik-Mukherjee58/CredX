# 13 Testing strategy (A13)

This document specifies how CredX is tested: test types, conventions, mandatory suites, coverage, flaky-test handling, the load-test plan, and the test or measurement that verifies every NFR.

- **Source:** derived from blueprint sections 4 and 14 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [04 Requirements](../product/04-requirements.md), [Engineering gates](../roadmap/engineering-gates.md), [12 Deployment architecture](12-deployment-architecture.md), [Financial data architecture](financial-data-architecture.md), [Data processing architecture](data-processing-architecture.md), [09 ML architecture](09-ml-architecture.md), [10 Event architecture](10-event-architecture.md), [11 Security architecture](11-security-architecture.md).
- **ADRs:** [ADR-0003](../adr/0003-money-as-integer-minor-units.md), [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md).

**Gate rule:** a test that was not run counts as failed, and written code is not evidence.

## Test types

| Type | Runtime | Tool | Location | What it proves | When it runs | First level |
|---|---|---|---|---|---|---|
| Unit | Node, Python | Jest, Pytest | `apps/api/src/modules/*/__tests__/unit`, `apps/web/tests`, `intelligence/tests/unit` | Pure logic: money, state machines, validation, parsers, features | Pre-commit (changed files), PR | SDE-1 (Node), SDE-2 (Python) |
| Integration | Node | Jest with real PostgreSQL, MongoDB and Redis (Compose service containers) | `apps/api/src/modules/*/__tests__/integration` | Services and repositories against real stores, including constraints and transactions | PR | SDE-1 |
| API | Node | Jest and Supertest | `apps/api/tests/api` | Routes, middleware order, envelopes, error codes, permissions | PR | SDE-1 |
| Contract | Node, Python | Jest and Pytest validating against OpenAPI and JSON Schemas (validators under OD-17) | SDE-1: `apps/api/tests/contract`. Later: `intelligence/tests/contract`, `contracts/` | **SDE-1, if OD-17 item 1 approves ajv:** every API response in the API and journey tests is validated against its operation's response schema in `docs/api/openapi.v1.json`, envelope and error codes included. **SDE-1 fallback, if ajv is declined:** responses are validated with the shared Zod response schemas in `packages/contracts`, and a script checks that every OpenAPI operation has a matching Zod schema. This is **weaker**, because it does not test the OpenAPI document itself. Nothing is installed until OD-17 is decided. **Later:** Node and Python agree on internal (SDE-2) and event (SDE-3) schemas | PR | SDE-1 (OpenAPI), SDE-2 (Python), SDE-3 (events) |
| End-to-end (API journeys) | Node | Jest and Supertest over the running Compose stack | `apps/api/tests/journeys` | Whole journeys (J1 to J9) through the public API | PR (smoke), gate (full) | SDE-1 |
| End-to-end (browser) | Browser | Playwright (Proposed, OD-06b) | `apps/web/e2e` | UI walkthroughs and screenshots for gate evidence | Nightly, gate | SDE-2 |
| Database integration | Node | Jest and knex | `apps/api/tests/db` | Migrations up from empty and from the previous release; every named constraint, trigger and index; RLS policies | PR | SDE-1 (RLS SDE-2) |
| ML evaluation | Python | Pytest | `intelligence/tests/ml` | Leakage guard, reproducibility, calibration, parity, excluded attributes, drift | PR (fast subset), nightly (full) | SDE-3 |
| Load | Load tool | k6 (Proposed, OD-06c) | `load-tests/` | NFR-PERF targets on declared hardware | Gate | SDE-3 |
| Security | Node, CI | Jest, gitleaks (OD-06e), npm audit, pip-audit (OD-06f) | `apps/api/tests/security` | Isolation suite, role negatives, token reuse, lockout, redaction, malicious files, RLS bypass | PR | SDE-1 |
| Regression | All | The full suite above | All | Nothing previously verified broke | Nightly, gate | SDE-1 |

## Conventions

1. **Requirement ID in every test title.** Example: `it('FR-APP-02 rejects an illegal transition from SUBMITTED to DRAFT')` or `def test_NFR_ML_05_leakage_check_fails_on_late_transaction()`. Gate audits search titles for each ID.
2. **Arrange, act, assert**, with one behaviour per test.
3. **Factories with obviously fake data** (PAN ABCDE1234F, phone +91 90000 00000, `@example.com` emails). No real personal data in fixtures.
4. **Injected clock.** Services read time from a clock dependency so that lockout windows, expiry, DPD and business dates are tested deterministically, including midnight in Asia/Kolkata.
5. **Seeded randomness.** Node tests seed any random source; Python tests and the synthetic generator take an explicit seed.
6. **No database mocking in integration tests.** Integration and API tests use real PostgreSQL, MongoDB and Redis. Mocks are allowed only for external systems (the LMS, the email provider) and, in Node unit tests, for the Python HTTP client.
7. **Isolation between tests:**
   - **Database writes:** each test runs in a transaction rolled back at the end, where possible.
   - **Suites that need committed data** (outbox relay, jobs): reset per suite by truncating tables, and Mongo collections are dropped per suite.
8. **Tests never depend on order**, never sleep for timing (they poll with a timeout), and never call the internet.

## Mandatory suites

| Suite | Proves | Requirement IDs | Level |
|---|---|---|---|
| Money golden tests | G1 to G3 and further golden files match to the paisa; both identities hold | FR-FIN-01, NFR-FIN-01, NFR-FIN-02 | SDE-1 |
| State-machine transitions | Every allowed transition succeeds and every forbidden transition returns 409 INVALID_STATE_TRANSITION, for each machine in [06 Domain model](06-domain-model.md) | FR-APP-02, FR-APP-03 | SDE-1 (more machines at SDE-2) |
| Tenant isolation suite | Every tenant-scoped endpoint returns 404 for another tenant, with no side effects ([Multi-tenancy](multi-tenancy.md)); deactivation in one tenant leaves the member's sessions and rows in another tenant unchanged (CX-A.R07) | NFR-SEC-01, FR-ORG-01 | SDE-1 |
| Role negative tests | Every role without a route's permission gets 403. **Grant table (FR-IAM-12):** every grant outside the system-role table gets 403 and writes nothing, through POST /auth/invitations, POST /users, re-invitation and PATCH /users/{id}/role. For ORG_ADMIN that is ORG_OWNER, ORG_ADMIN and RISK_MANAGER. A re-invitation over a pending RISK_MANAGER invitation gets 403 and leaves the old invitation unchanged. **Current role (FR-IAM-12):** ORG_ADMIN changing the role of, or deactivating, an ORG_OWNER, an ORG_ADMIN or a RISK_MANAGER gets 403 and writes nothing; ORG_OWNER doing each of these is allowed, subject to FR-ORG-05. **Self actions:** a self role change and a self-deactivation each get 422. **Acceptance (FR-IAM-05):** by a new user; by an existing user with the right password; with a wrong password (counted toward lockout, invitation unused); when a membership already exists (409). Test titles name FR-IAM-05, FR-IAM-07 and FR-IAM-12. | FR-IAM-05, FR-IAM-07, FR-IAM-12 | SDE-1 |
| Log redaction | The borrower journey's PAN, phone, password and tokens never appear in logs | NFR-SEC-11 | SDE-1 |
| Idempotency replay | Same key, same body replays; different body returns 409 IDEMPOTENCY_KEY_REUSED | NFR-FIN-03 | SDE-2 |
| Outbox crash | Crash between commit and publish, and between publish and marking, gives exactly one side effect | NFR-REL-03 | SDE-3 |
| Consumer replay | Replaying a topic twice leaves the database unchanged after the first replay | NFR-REL-03 | SDE-3 |
| Leakage guard | A late-timestamped source fails the training pipeline | NFR-ML-05 | SDE-3 |
| Reproducibility check | Two training runs match within 1e-6 | NFR-ML-01 | SDE-3 |

## Coverage targets

- **Targets:** at least 80% line coverage on services, and 100% on money and policy logic (`money.js`, rounding, schedules, the policy evaluator) (NFR-MNT-01).
- **Not sufficient on its own:** coverage is necessary but not sufficient. A gate also needs the mandatory suites and the NFR verification below, and a line counted as covered by a test that asserts nothing is not evidence.
- **Reporting:** coverage is reported per module in CI. A drop below target fails the build for money and policy, and warns for services until the SDE-1 gate.

## Flaky-test policy

- **Quarantine:** a test that fails intermittently is quarantined, marked skip with a tag referencing a tracked finding.
- **Owner and deadline:** each quarantined test has an owner and a **7-day** fix limit. After that it must be fixed or deleted, with the requirement re-covered by another test.
- **At gates:** quarantined tests are listed at every gate with their owner and age. A quarantined test covering an S0 or S1 area blocks the gate.
- **Never auto-retry:** a test is never retried automatically to make CI green.

## Load-test plan (SDE-3)

| Item | Plan |
|---|---|
| Scenarios | (1) Read mix: application list by status, application detail, borrower search. (2) Write mix: create borrower, create and submit application, upload a document. (3) Statement processing: 50-page, 12-month synthetic statements with 4 workers. (4) Single PD inference including SHAP. (5) Batch rescore of 100k loans (Staff). |
| Data volume | 100k applications with their borrowers, products and history in the database, created by the SDE-2 seed scripts (blueprint section 13) |
| Load | 50 requests per second per API pod for scenarios 1 and 2 (NFR-PERF-01 target); ramp up, then 15 minutes of steady state |
| Hardware declaration | Each report states CPU, memory and pod sizes (target pod 2 vCPU, 4 GB), node types, data-store sizes, replica counts and software versions |
| Metrics captured | p50, p95 and p99 latency per route; error rate; throughput; CPU and memory per pod; database pool usage; queue depth and age; consumer lag; Python latency |
| Report template | Environment; workload; results table per target, showing target, measured and pass or fail; limitations (what was not representative); raw output files stored under `docs/evidence/sde-3/` |

No measured numbers exist yet. Every NFR-PERF value is a target until a report shows a measurement.

## NFR verification

Every NFR in [04 Requirements](../product/04-requirements.md) has a named verification method.

| NFR | Verification method | Level |
|---|---|---|
| NFR-SEC-01 | Tenant isolation suite in CI | SDE-1 |
| NFR-SEC-02 | gitleaks output in CI; config-loader test refusing to start without secrets | SDE-1 |
| NFR-SEC-03 | Database inspection test of hash format and token storage | SDE-1 |
| NFR-SEC-04 | Masking response tests; log-capture test; database inspection for plaintext PII | SDE-2 |
| NFR-SEC-05 | npm audit and pip-audit output in CI, with dated exceptions | SDE-2 |
| NFR-SEC-06 | Header tests on SPA and API responses; browser storage test | SDE-1 |
| NFR-SEC-07 | Malicious PDF test set | SDE-2 |
| NFR-SEC-08 | Database inspection for unwrapped keys; master-key re-wrap drill | SDE-1, Staff |
| NFR-SEC-09 | Response-equality tests for auth; error-body tests | SDE-1 |
| NFR-SEC-10 | Service-token misuse test; NetworkPolicy check in staging | SDE-2 |
| NFR-SEC-11 | Log redaction suite | SDE-1 |
| NFR-FIN-01 | Schema test on money columns; contract tests on money JSON; lint rule | SDE-1 |
| NFR-FIN-02 | Money golden tests | SDE-1 |
| NFR-FIN-03 | Idempotency replay suite | SDE-2 |
| NFR-FIN-04 | Reconciliation fixtures and assessment test on an UNRECONCILED profile | SDE-2 |
| NFR-FIN-05 | Money helper currency tests; org currency-lock API test | SDE-1 |
| NFR-FIN-06 | Dates helper tests around midnight in the business time zone (injected clock) | SDE-1 |
| NFR-FIN-07 | Fault-injection test after the business write and before commit | SDE-1 |
| NFR-AUD-01 | Replay test of 100 stored assessments | SDE-3 |
| NFR-AUD-02 | Trigger and grant tests on every append-only table | SDE-1 |
| NFR-AUD-03 | Lineage test from assessment to document hashes | SDE-2 |
| NFR-PERF-01 | k6 load report (scenarios 1 and 2) | SDE-3 |
| NFR-PERF-02 | Statement-processing benchmark (scenario 3) | SDE-3 |
| NFR-PERF-03 | Inference latency benchmark from inference records (scenario 4) | SDE-3 |
| NFR-PERF-04 | Batch rescore benchmark (scenario 5) | Staff |
| NFR-REL-01 | Monthly availability report from probe data | Staff |
| NFR-REL-02 | Worker-kill test; failed-jobs routing test | SDE-2 |
| NFR-REL-03 | Outbox crash and consumer replay suites | SDE-3 |
| NFR-DR-01 | Timed restore drill in staging | Staff |
| NFR-OBS-01 | Log schema test; trace inspection for one statement upload and one batch rescore | SDE-3 |
| NFR-ML-01 | Reproducibility check | SDE-3 |
| NFR-ML-02 | Database query over model-influenced assessments | SDE-3 |
| NFR-ML-03 | Fairness report attached to every approved model (manual review) | Principal |
| NFR-ML-04 | Offline and online parity test | SDE-3 |
| NFR-ML-05 | Leakage guard | SDE-3 |
| NFR-ML-06 | Split audit in the training report | SDE-3 |
| NFR-ML-07 | Model card and training report review (prevalence, PR-AUC, weighting) | SDE-3 |
| NFR-ML-08 | Calibration metrics present for every registered PD version | SDE-3 |
| NFR-ML-09 | Evaluation report review (baseline against candidate) | SDE-3 |
| NFR-ML-10 | Excluded-attribute registration test; fairness report proxy section | SDE-3, Principal |
| NFR-ML-11 | Model registry check that every version has a complete card | SDE-3 |
| NFR-MNT-01 | ESLint, boundary lint and coverage reports in CI | SDE-1 |
| NFR-ACC-01 | jest-axe in component tests; keyboard-only walkthrough | SDE-2 |
| NFR-PRIV-01 | Retention job test with clock fixtures | Staff |
| NFR-PORT-01 | Timed `docker compose up` on a clean clone | SDE-1 |
