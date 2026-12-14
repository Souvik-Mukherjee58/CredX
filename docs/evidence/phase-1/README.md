# Phase 1 (SDE-1 quality) gate evidence

Collected on 2026-12-15 on `main` at commit `b1b065a` (CI run 49397056780: static, integration, security and e2e all success, [ci-run-49397056780.json](ci-run-49397056780.json)). Every file below is the raw output of the command named on its first line.

## Commands

| Check | Output | Result |
|---|---|---|
| ESLint (complexity 10, max-params 4, max-lines 250 in source, no console) | [lint.txt](lint.txt) | exit 0 |
| Prettier | [format-check.txt](format-check.txt) | exit 0 |
| Typecheck (checkJs strict) | [typecheck.txt](typecheck.txt) | exit 0 |
| Architecture checker (250-line source cap, cycles, facades) | [check-arch.txt](check-arch.txt) | exit 0 |
| Docs checker | [docs-check.txt](docs-check.txt) | exit 0, 0 errors |
| Type-escape ratchet | [check-types.txt](check-types.txt) | 0 loose types, 0 casts, 0 suppressions |
| madge cycles | [check-cycles.txt](check-cycles.txt) | no cycles |
| dependency-cruiser layer rules | [check-deps.txt](check-deps.txt) | no violations |
| jscpd duplication (threshold 1%) | [check-dup.txt](check-dup.txt) | exit 0 |
| Unit tests | [test-unit.txt](test-unit.txt) | exit 0 |
| Web component tests | [test-web.txt](test-web.txt) | exit 0 |
| Integration, security, contract, journey tests (real stores) | [test-integration.txt](test-integration.txt) | exit 0 |
| All tests with coverage | [vitest-coverage.txt](vitest-coverage.txt), [coverage-summary.json](coverage-summary.json), [coverage-by-package.json](coverage-by-package.json) | 30 files, 230 tests passed; thresholds met |
| Playwright (G1 journey and axe on all 16 pages) | [playwright.txt](playwright.txt) | 2 passed |
| Persistence across a container restart | [persistence-check.txt](persistence-check.txt) | PASS |
| Metrics (size, tests, large files, escapes, console calls) | [metrics.json](metrics.json) | see below |

## Coverage per package

From [coverage-by-package.json](coverage-by-package.json):

| Package | Lines | Branches | Target |
|---|---|---|---|
| apps/api/src | 97.9% | 90.39% | 95% lines, 90% branches (now enforced in `vitest.config.js`) |
| packages/contracts money and finance (money, EMI, DTI) | 100% | 100% | 100% |
| apps/web/src api, hooks and forms | 99.48% | 89.61% | 90% lines (enforced) |

## Phase 1 items

| Item | Where | Evidence |
|---|---|---|
| 1.1 Audit findings | PA-F-26, PA-F-29 in code and docs; PA-F-24 safest option; PA-F-12 to PA-F-34 and AP-01 in docs; PA-F-20 left to the owner | `apps/api/tests/security/members.test.js`; ENGINEERING_STATUS "Open findings"; DECISIONS-PENDING items 16 and 17 |
| 1.2 Types | Typed route layer (`apps/api/src/http/types.js`), typed repository rows, `scripts/quality/type-escapes.js` in CI | [check-types.txt](check-types.txt) |
| 1.3 Structure | ESLint caps, `check:arch` 250-line source cap, madge, dependency-cruiser (`.dependency-cruiser.cjs`), jscpd (`.jscpd.json`), pino instead of console | [lint.txt](lint.txt), [check-cycles.txt](check-cycles.txt), [check-deps.txt](check-deps.txt), [check-dup.txt](check-dup.txt) |
| 1.4 Errors and validation | `errorEnvelope` and `ERROR_STATUS` in contracts; Zod for body, query, params and headers (If-Match, X-CSRF, multipart content type); default strict query and body | `apps/api/tests/security/endpoint-matrix.test.js`, `error-envelope.test.js` |
| 1.5 Tests per endpoint | Happy paths (existing suites), validation matrix, 401 and 403-per-role sweeps (`roles.test.js`), 404 per foreign id (`isolation.test.js`), money edges (`integration/edges.test.js`) | [test-integration.txt](test-integration.txt) |
| 1.6 Frontend | React Hook Form + zodResolver with shared schemas, component tests (Testing Library + MSW), schema parity, axe on every page | `apps/web/tests/`, `apps/web/e2e/a11y.spec.js` |

## Known limits

- MFA at invitation acceptance (PA-F-28) is specified in the documents but not built: MFA is an SDE-2 capability and no MFA code exists yet.
- CI run 49395721529 on `main` failed (the persistence check hit the login rate limit after the new axe journey); it was fixed forward in `b1b065a` ([ci-run-49395721529-failed.json](ci-run-49395721529-failed.json)).
- Test cases in [metrics.json](metrics.json) count `it(` calls, so an `it.each` table counts once; Vitest reports 230 executed tests.
