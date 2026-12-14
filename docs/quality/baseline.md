# Quality baseline (Phase 0)

Measured on 2026-12-15 at commit `3c900c3` (branch `main`, after the fast-forward from `origin/sde-1`). Nothing in the product code was changed to take these measurements. Every number below comes from a command whose output is saved in [docs/evidence/phase-0/](../evidence/phase-0/). The final report compares against this page.

## How it was measured

| Measure | Command | Output file |
|---|---|---|
| Lines, files, tests, type escapes, large files, console calls | `node scripts/quality/metrics.js` | [metrics.json](../evidence/phase-0/metrics.json), [type-escapes-list.txt](../evidence/phase-0/type-escapes-list.txt) |
| Lint, format, typecheck, architecture, docs | `npm run lint`, `format:check`, `typecheck`, `check:arch`, `docs:check` | [lint.txt](../evidence/phase-0/lint.txt), [format-check.txt](../evidence/phase-0/format-check.txt), [typecheck.txt](../evidence/phase-0/typecheck.txt), [check-arch.txt](../evidence/phase-0/check-arch.txt), [docs-check.txt](../evidence/phase-0/docs-check.txt) |
| Tests and coverage | `npx vitest run --coverage` (local Docker stores) | [vitest-coverage.txt](../evidence/phase-0/vitest-coverage.txt), [coverage-summary.json](../evidence/phase-0/coverage-summary.json) |
| Complexity, parameters, 250-line cap | `npx eslint apps/api/src apps/web/src packages/contracts/src` with `max-params 4`, `complexity 10`, `max-lines 250` added on the command line | [eslint-strict-probe.txt](../evidence/phase-0/eslint-strict-probe.txt) |
| Import cycles | `npx madge@8.0.0 --circular` | [madge.txt](../evidence/phase-0/madge.txt) |
| Duplication | `npx jscpd@5.4.3` (default 50-token minimum) | [jscpd.txt](../evidence/phase-0/jscpd.txt) |
| CI | `gh run view 49362370854` | [ci-run-49362370854.json](../evidence/phase-0/ci-run-49362370854.json) |

## Source size

52 source files, 5,726 lines in `apps/api/src`, `apps/web/src` and `packages/contracts/src`.

| Area | Files | Lines |
|---|---|---|
| api (root: app, deps, modules, server) | 4 | 162 |
| api/config | 1 | 62 |
| api/http | 3 | 317 |
| api/platform | 8 | 444 |
| api/modules/audit | 2 | 166 |
| api/modules/borrowers | 1 | 340 |
| api/modules/calculations | 1 | 71 |
| api/modules/dashboard | 1 | 29 |
| api/modules/documents | 2 | 310 |
| api/modules/identity | 5 | 819 |
| api/modules/loan-applications | 4 | 557 |
| api/modules/loan-products | 1 | 194 |
| api/modules/organizations | 1 | 163 |
| web (root) | 2 | 169 |
| web/api | 1 | 86 |
| web/components | 1 | 196 |
| web/lib | 2 | 58 |
| web/pages | 5 | 1,009 |
| packages/contracts | 7 | 574 |

## Tests

Cases are counted as `it(` and `test(` calls in each file.

| Type | Files | Cases |
|---|---|---|
| api unit | 2 | 16 |
| api integration | 3 | 33 |
| api security (isolation, roles, hardening) | 3 | 27 |
| api contract (ajv against OpenAPI) | 3 | 5 |
| api journeys | 1 | 1 |
| contracts unit | 3 | 16 |
| scripts unit | 1 | 2 |
| web component | 0 | 0 |
| web e2e (Playwright) | 1 | 1 |

Vitest result: 16 files, 107 tests, all passed (the Playwright journey runs separately in CI).

## Coverage (Vitest, V8)

Coverage includes `apps/api/src` and `packages/contracts/src`; the web app has no coverage measurement.

| Scope | Lines | Branches | Functions | Statements |
|---|---|---|---|---|
| All included files | 96.34% (1134/1177) | 86.68% (573/661) | 94.91% (355/374) | 94.29% (1256/1332) |

Per-file figures are in [vitest-coverage.txt](../evidence/phase-0/vitest-coverage.txt). Configured thresholds: 90% lines on `apps/api/src/**`, 100% lines and functions on `money.js` and `finance.js`.

## Type escapes

Scanned in `apps/api/src`, `apps/web/src` and `packages/contracts/src`.

| Kind | Count |
|---|---|
| Loose JSDoc types (`*`, `any`, `Object`, `Function` inside a type tag) | 57 (first recorded as 67; see the note below) |
| JSDoc casts (`/** @type {T} */ (expr)`) | 21 |
| Suppressions (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, coverage ignores) | 0 |

**Correction (2026-12-15):** the first scan counted the ` * ` at the start of each continuation line of a multi-line JSDoc type as the `*` type, which gave 67. The scanner was fixed and a unit test added (`scripts/quality/tests/type-escapes.test.js`); re-run on the baseline commit `3c900c3` it gives 57 loose types, 21 casts and 0 suppressions ([type-escapes-corrected.json](../evidence/phase-0/type-escapes-corrected.json)). The original output is kept in [metrics.json](../evidence/phase-0/metrics.json).

The web app is not type-checked at baseline (`tsconfig.json` includes only the API, contracts, scripts and migrations).

## Structure

| Measure | Value |
|---|---|
| Files over 250 lines | 4: `borrowers/index.js` (340), `loan-applications/index.js` (301), `web/pages/borrowers.jsx` (300), `web/pages/applications.jsx` (257) |
| Files over 300 lines | 2: `borrowers/index.js`, `loan-applications/index.js` |
| ESLint `max-lines` cap in force | 400 |
| Functions over complexity 10 | 0 (cap 10 already enforced) |
| Functions over 4 parameters | 2: `loadTarget` (5), `transition` (6) |
| Console calls | 1: `apps/api/src/server.js:20` |
| Import cycles (madge) | 0 |
| Import cycles, oversized files, boundary breaks (`check:arch`) | 0, 0, 0 |
| Duplication (jscpd) | 3 clones, 36 duplicated lines (0.63%), 260 tokens (0.68%) |
| dependency-cruiser | Not configured at baseline: no layer rules exist, so there is nothing to count |

## Static checks

| Check | Result |
|---|---|
| Lint | exit 0 |
| Format | exit 0 |
| Typecheck | exit 0 |
| Architecture | exit 0 (`files=76 oversized=0 cycles=0 boundaries=0`) |
| Docs checker | exit 0 (`errors=0 warnings=20`) |

## Open audit findings

From the round-4 Phase A audit ([audit-report.md](../evidence/phase-a/audit-report.md)).

| S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|
| 0 | 0 | 7 | 12 | 19 |

S2: PA-F-12, PA-F-24, PA-F-26, PA-F-28, PA-F-29, PA-F-33, PA-F-34. S3: PA-F-14 to PA-F-21, PA-F-30, PA-F-31, PA-F-32, AP-01. The SDE-1 gate audit (CX-1.A) has not been run.

## CI

Run 49362370854 on `3c900c3` (push to `main`): success, 2 min 49 s overall.

| Job | Duration | Result |
|---|---|---|
| static | 28 s | success |
| integration | 49 s | success |
| security | 27 s | success |
| e2e | 2 min 15 s | success |

Not in CI at baseline: mutation testing, load tests, madge, jscpd, dependency-cruiser, web coverage, component tests.
