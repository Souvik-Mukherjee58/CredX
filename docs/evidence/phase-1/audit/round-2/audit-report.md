# Quality run Phase 1 (SDE-1) gate audit, round 2

- **Verdict: PASS**, with the independence caveat below. Zero open S0 and S1; every gate check has evidence.
- **Commit audited:** `b0e432b05564d3ec1f3ae6e6f340806bf56fbd70` (`main`). Static gates, Vitest, coverage and Playwright were re-run at b0e432b; the lockout race and the planted-file probes ran at `4a2f5b2`, whose code paths b0e432b does not change.
- **CI:** run 49501706056 on b0e432b, success, 4 of 4 jobs. The run before it (49500779036 on 4a2f5b2) failed and was fixed forward by b0e432b.
- **Open at HEAD:** S0 0, S1 0, S2 1 (new), S3 8 (3 new, 5 carried as round-1 debt). One owner decision.
- **Independence:** the auditor was a **subagent of the session that built and remediated this work**. That is weaker independence than the fresh session `engineering-gates.md` requires (see DECISIONS-PENDING item 22). It trusted no earlier report and verified by reading code and running commands. Its only repository writes were the raw outputs in [commands/](commands/); a planted test file was created and deleted for the dependency probe.
- **How this file was written:** subagents may not write report files, so the building session wrote this report from the auditor's returned text without changing findings or severities.

## Round-1 findings

| ID | Severity | Round-2 status | Evidence |
|---|---|---|---|
| QR1-F-01 | S1 | Closed | `hardening.test.js` asserts `PHONE` and its last 10 digits and adds a phone search |
| QR1-F-02 | S1 | Closed (related gap QR2-F-01) | Live, two runs: 8 parallel wrong passwords locked the account; the right password then got 401 |
| QR1-F-03 | S1 | Closed | Live SPA headers match 11 exactly; API `Cache-Control: no-store`; `security.spec.js` passes |
| QR1-F-04 | S2 | Closed | Status document header and rows restored |
| QR1-F-05 | S2 | Partly closed | FR-IAM-12 and POST /auth/invitations aligned; POST /users text not (QR2-F-02) |
| QR1-F-06 | S2 | Closed | `document-status.js` with tests over every pair |
| QR1-F-07 | S2 | Owner decision | bcrypt instead of argon2id (DECISIONS-PENDING 1, ADR-0013) |
| QR1-F-08 | S2 | Closed | Screenshots regenerated; synthetic phone shown |
| QR1-F-09 | S2 | Closed (small gaps QR2-F-04) | A planted `*.handlers.js` importing a repository is flagged; audit SQL in `audit.repository.js`; fitness scan passes |
| QR1-F-10 | S2 | Closed | Strict DELETE bodies; matrix covers every non-GET route |
| QR1-F-11 to F-13 | S3 | Closed | Check order, citation and 409 text fixed |
| QR1-F-14 to F-18 | S3 | Open debt | Timed clean clone, `tests/db` suite, upload form validation, upload hook compensation, advisories and digests |
| QR1-F-19 | S3 | Closed | Provenance README |

## Gate checks and quality criteria (at b0e432b)

| Check | Result |
|---|---|
| lint, format, typecheck | exit 0 |
| check:arch | 131 files, 0 oversized, 0 cycles, 0 boundary breaks |
| docs:check | 0 errors |
| check:types | 0 loose types, 0 casts, 0 suppressions |
| check:cycles, check:deps | no cycles, 0 violations |
| check:dup | 0.29% |
| Vitest with coverage | 32 files, 236 tests, 0 skipped; api 97.85% lines, 90.29% branches; money and finance 100%; web api, hooks and forms 99.48% |
| Playwright a11y and security | pass; journey passes in CI run 49501706056 |
| gitleaks ignore entry | acceptable: one fingerprint for a synthetic test password, recorded under DECISIONS-PENDING 10 |
| Q1 to Q7 | all pass (Q6 with the QR2-F-02 text gap) |

## New findings

| ID | Severity | Where | Finding | Suggested fix |
|---|---|---|---|---|
| QR2-F-01 | S2 | `apps/api/src/modules/identity/auth.service.js:92-114` | Guesses already in flight are checked against the real hash, and a correct one resets the counter. Live: 8 parallel wrong passwords then the right one 0.02 s later gave 200 and left the counter at 0. Each burst gets as many checks as concurrent requests. | Reserve the attempt under a row lock before verifying; release it on success; test N parallel requests with the right password last. |
| QR2-F-02 | S3 | `docs/api/openapi.v1.json` POST /users | Omits SENIOR_UNDERWRITER from the roles an ORG_ADMIN cannot grant. | Add it; cite PA-F-24 and DECISIONS-PENDING 16. |
| QR2-F-03 | S3 | `apps/web/nginx/default.conf` | API responses through nginx carry helmet's and nginx's security headers twice. | Hide helmet's copies in `/api/`. |
| QR2-F-04 | S3 | `.dependency-cruiser.cjs`, `apps/api/tests/unit/fitness.test.js` | The repository allow-list covers only `modules/`; the SQL scan only matches receivers named `tx`, `db`, `q`, `sp`, `trx`. | Widen both. |

## Accepted deviations

bcrypt (DECISIONS-PENDING 1); PA-F-24 safest option (16); gitleaks ignore entries (10); subagent audit independence (22).
