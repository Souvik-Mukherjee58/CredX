# Quality run Phase 1 (SDE-1) gate audit, round 1

- **Verdict: FAIL.** 3 open S1 findings; evidence incomplete for Q1, Q2, Q3, the documentation check and NFR-SEC-06.
- **Commit audited:** `52464156a1fa04a7fdd256d3c10a96fc467b6a3d` (`main`), CI run 49397951111 green on that commit.
- **Date:** 2026-12-15.
- **Counts:** S0 0, S1 3, S2 7, S3 9.
- **Independence:** the auditor was a **subagent of the building session**. That is weaker independence than the fresh session that `engineering-gates.md` requires. It trusted no earlier report and checked by reading code and running commands.
- **How this file was written:** the harness refused the subagent's own file writes ("Subagents should return findings as text"). The building session wrote this report from the subagent's returned text without changing its findings or severities. The raw command outputs were written by the auditor in [commands/](commands/), each starting with the command, the date and the commit SHA.

## Gate checks and quality criteria

| Check | Result | Evidence (`commands/`) |
|---|---|---|
| Functional | API journey passed locally; UI journey passed in CI only; committed screenshots stale (QR1-F-08) | vitest-coverage.txt, ci-e2e-job-log.txt |
| Regression | 30 files, 230 tests passed, 0 skipped | vitest-coverage.txt, q1-skip-only-search.txt |
| Integration | Pass against real Postgres, Mongo and Redis | vitest-coverage.txt |
| Security | Isolation and role sweeps pass; npm audit exit 0; gitleaks no leaks | npm-audit.txt, gitleaks.txt |
| Database integrity | Partial (QR1-F-15) | none |
| API contracts | Pass (ajv) | vitest-coverage.txt |
| Architecture | lint, check:arch, cycles, deps exit 0; rule gaps (QR1-F-09) | lint.txt, check-arch.txt, check-cycles.txt, check-deps.txt, q2-depcruise-probe.txt |
| Documentation | docs check exit 0; status document damaged (QR1-F-04) | docs-check.txt, engineering-status-header.txt |
| CI | Green on HEAD, run 49397951111, all 4 jobs | gh-run-list.txt, gh-run-view-49397951111.txt |
| Q1 types and test integrity | **Fail:** 0 loose types, casts, suppressions; no skip/only/todo; thresholds only raised; one assertion weakened (QR1-F-01) | check-types.txt, q1-*.txt |
| Q2 structure | **Partial:** largest source file 236 lines; complexity and max-params pass; 0 cycles; jscpd 0.29%; 0 console calls; layering gaps (QR1-F-09) | q2-*.txt, check-dup.txt |
| Q3 errors and validation | **Partial:** one envelope and code catalogue; Zod on body, query, params, If-Match and X-CSRF; stack-trace test exists; DELETE bodies not strict (QR1-F-10) | none |
| Q4 endpoint tests and coverage | **Pass:** api 97.9% lines, 90.39% branches; money and finance 100% | coverage-by-package.txt |
| Q5 frontend | **Pass** with S3 gaps: RHF + zodResolver, 71 web tests, schema parity, axe on 16 pages, api/hooks/forms 99.48% lines | test-web.txt, playwright-a11y.txt |
| Q6 audit findings | **Partial:** PA-F-26 and PA-F-29 in code and tests; 11 document fixes spot-checked and present; status rows not updated (QR1-F-04); PA-F-24 text inconsistent (QR1-F-05); check-order deviation (QR1-F-11) | pa-f-24-doc-consistency.txt |
| Q7 tenant isolation and synthetic data | **Partial:** every repository and service query scoped by `organization_id` from the token; fixtures use invalid PANs and phones; a committed screenshot does not (QR1-F-08) | q7-*.txt |

## Findings

| ID | Severity | Where | Finding | Suggested fix |
|---|---|---|---|---|
| QR1-F-01 | S1 | `apps/api/tests/security/hardening.test.js:40` | The redaction test checks that `9000000000` never appears in logs; the fixture phone became `+910000000000`, so the phone is no longer tested. An assertion was weakened in the run's range. | Assert on the harness `PHONE` (and its last 10 digits); add a phone search to the redaction journey. |
| QR1-F-02 | S1 | `apps/api/src/modules/identity/auth.service.js:37-48, 74-90` | The lockout counter (FR-IAM-04) is read without a lock and overwritten. Reproduced twice: 8 parallel wrong passwords did not lock the account. | Increment atomically (`UPDATE ... RETURNING` or `SELECT ... FOR UPDATE` in one transaction); test with parallel failures. |
| QR1-F-03 | S1 | `apps/web/nginx/default.conf:11-15` | NFR-SEC-06 not verified: no SPA header test, no browser-storage test; HSTS, Cross-Origin-Opener-Policy and CSP `object-src 'none'` from 11 are missing. | Add the headers and a Playwright test for them and for no token in localStorage or sessionStorage. |
| QR1-F-04 | S2 | `docs/ENGINEERING_STATUS.md` | Commit 9c23d10 deleted the title, level lines and intro and left a fragment at line 1; fixed findings still "Open". | Restore the header; mark the fixed rows. |
| QR1-F-05 | S2 | `docs/product/04-requirements.md:36`, `docs/api/openapi.v1.json:349` | FR-IAM-12 and the POST /auth/invitations description still let ORG_ADMIN grant SENIOR_UNDERWRITER. | Align with PA-F-24 and cite DECISIONS-PENDING 16. |
| QR1-F-06 | S2 | `apps/api/src/modules/documents/` | FR-DOC-02 has no document status model or forward-only test. | Pure status machine with a unit test over every pair. |
| QR1-F-07 | S2 | `apps/api/src/platform/passwords.js` | NFR-SEC-03 says argon2id; code uses bcrypt (ADR-0013 Proposed). | Owner decision, or move to argon2id. |
| QR1-F-08 | S2 | `docs/evidence/sde-1/screenshots/*.png` | Screenshots predate the new UI; G1-03b shows `+919000000000`, a plausible real mobile. | Replace with current screenshots. |
| QR1-F-09 | S2 | `.dependency-cruiser.cjs:24-29`, `apps/api/src/modules/audit/index.js:45-98` | Layer rules go by file name: a planted `a.handlers.js` importing a repository was not flagged; the audit facade runs SQL. | Allow-list who may import repositories; move audit SQL to `audit.repository.js`. |
| QR1-F-10 | S2 | `apps/api/src/http/router.js:119-125` | DELETE routes accept unknown body keys; the matrix tests only POST and PATCH. | Strict empty body on DELETE; add DELETE to the matrix. |
| QR1-F-11 | S3 | `members.service.js:120-124` | Role change checks the new role after the version, against authorization.md step 4. | Check the new role before the version. |
| QR1-F-12 | S3 | `authorization.md:134` | Cites `roles.test.js`; the PA-F-26 tests are in `members.test.js`. | Fix the citation. |
| QR1-F-13 | S3 | `openapi.v1.json:349` | Says 409 DUPLICATE for an existing member; code returns 409 CONFLICT. | Align the text. |
| QR1-F-14 | S3 | NFR-PORT-01 | No timed clean-clone record (CI reached a healthy stack in about 74 s). | Record it. |
| QR1-F-15 | S3 | tests | No `tests/db` constraint, trigger and index suite. | Add one. |
| QR1-F-16 | S3 | `apps/web/src/pages/borrowers/documents.jsx`, contracts `errors.js` | Upload is not a validated form; 69.6% and 53.3% line coverage. | Validate and test. |
| QR1-F-17 | S3 | `documents.service.js:115-124` | A failing after-upload hook would delete the file after its row committed (no hook at SDE-1). | Separate the hooks from the compensation. |
| QR1-F-18 | S3 | dependencies | npm audit moderate dev-only advisories; gitleaks image pinned by tag. | Track; pin by digest. |
| QR1-F-19 | S3 | evidence | Partial sde-1 evidence from an unfinished session committed; requirement table cites CI run 48679594306. | Label or remove; cite current runs. |

## Requirement map

- **Verified:** FR-IAM-01, 02, 03, 05, 06, 07, 11; FR-ORG-01, 02, 05; FR-BOR-01, 02, 03; FR-DOC-01; FR-FIN-01, 02; FR-PRD-01; FR-APP-01, 02, 03, 04; FR-RPT-01; NFR-SEC-01, 02, 08, 09; NFR-FIN-01, 02, 05, 06, 07; NFR-AUD-02; NFR-MNT-01.
- **Partially verified:** FR-IAM-04 (F-02), FR-IAM-12 (F-05), FR-DOC-02 (F-06), FR-AUD-01 (rollback checked for borrowers only), NFR-SEC-03 (F-07), NFR-SEC-06 (F-03), NFR-SEC-11 (F-01), NFR-PORT-01 (F-14).

## Deviations from the Phase A documents

bcrypt instead of argon2id (ADR-0013, Proposed); Vitest and Playwright instead of Jest (ADR-0014); test layout differs from 13 and there is no `tests/db` suite; the audit facade runs SQL; SPA headers differ from 11; the ORG_ADMIN grant is narrower than the FR-IAM-12 text; no FR-DOC-02 status model; the role-change check order differs from authorization.md.
