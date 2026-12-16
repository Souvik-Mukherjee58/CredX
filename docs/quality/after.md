# Quality run: after

Final report of the 2026-12-15/16 quality run, compared with the [baseline](baseline.md) (commit `3c900c3`).
Measured at commit `de10ce5` on `main`, CI run 49743468124 (all six jobs green). Every number comes from a command
whose output is saved under [docs/evidence/final/](../evidence/final/) or the phase evidence folders linked below.

**The run ended at a stop condition.** Gate 2 (SDE-2) failed three audit rounds. One S1 is open: the PDF upload scan
is super-linear, so a small upload can block the API (R3-F-01, DECISIONS-PENDING 26). Gate 3 (SDE-3) passed in every
round. Details are under "Gate verdicts" below.

## Baseline versus after

| Measure | Baseline (`3c900c3`) | After (`de10ce5`) | Source (after) |
|---|---|---|---|
| Source files / lines (api, web, contracts) | 52 / 5,726 | 112 / 8,970 | [metrics.json](../evidence/final/metrics.json) |
| Vitest tests (unit, integration, security, contract, resilience, journeys, web) | 107 in 16 files | 447 in 58 files, all passed | [vitest-coverage.txt](../evidence/final/vitest-coverage.txt) |
| Python tests (`intelligence/`) | none | 37 passed | [ci-ml-49743468124.txt](../evidence/final/ci-ml-49743468124.txt) |
| Playwright tests | 1 | 4 passed (journey, axe on every page, security headers, no readable token) | [playwright.txt](../evidence/final/playwright.txt) |
| Coverage, all included files: lines / branches / functions / statements | 96.34 / 86.68 / 94.91 / 94.29 % | 97.65 / 90.82 / 94.84 / 95.94 % (web app now included) | [vitest-coverage.txt](../evidence/final/vitest-coverage.txt) |
| Coverage, `apps/api/src`: lines / branches | not reported separately | 98.53 / 91.64 % (gate 95 / 90) | [coverage-by-package.txt](../evidence/final/coverage-by-package.txt) |
| Coverage, money and finance | 100 % lines and functions | 100 / 100 / 100 % (lines, branches, functions) | same |
| Coverage, web api, hooks and forms | not measured | 99.48 % lines, 89.61 % branches | same |
| Type escapes: loose / casts / suppressions | 57 / 21 / 0 | 0 / 0 / 0 (ceiling 0, enforced) | [check-types.txt](../evidence/final/check-types.txt) |
| Files over 250 lines | 4 (cap was 400) | 0 (cap 250, enforced) | [check-arch.txt](../evidence/final/check-arch.txt) |
| Functions over 4 parameters | 2 | 0 (max-params 4, enforced) | [lint.txt](../evidence/final/lint.txt) |
| Console calls in source | 1 | 0 (no-console, enforced) | [metrics.json](../evidence/final/metrics.json) |
| Import cycles (madge) | 0 | 0 (CI gate) | [check-cycles.txt](../evidence/final/check-cycles.txt) |
| Layer rules (dependency-cruiser) | not configured | 0 violations, 10 rules (CI gate) | [check-deps.txt](../evidence/final/check-deps.txt) |
| Duplication (jscpd) | 3 clones, 36 lines (0.63 %) | 3 clones, 30 lines (0.34 %) (gate 1 %) | [check-dup.txt](../evidence/final/check-dup.txt) |
| Mutation score (Stryker) | not measured | 97.33 % in CI (727 killed); break 95 | [ci-mutation-49743468124.txt](../evidence/final/ci-mutation-49743468124.txt), [mutation evidence](../evidence/phase-2/mutation/README.md) |
| Mutation kill rate, Python (mutmut) | not measured | 0.8916 (740/830); floor 0.89 | [ci-ml-49743468124.txt](../evidence/final/ci-ml-49743468124.txt) |
| Load, CI strict (12 requests/s, 60 s steady) | not measured | list p95 6.54 ms, create p95 10.39 ms, login p95 271.46 ms, 0 % errors | [ci-load-strict-49743468124.txt](../evidence/final/ci-load-strict-49743468124.txt) |
| CI jobs on `main` | 4 | 6 (adds mutation and ml; e2e adds k6 smoke and strict) | [ci-run-49743468124.json](../evidence/final/ci-run-49743468124.json) |
| Docs checker | 0 errors, 20 warnings | 0 errors, 20 warnings (the same Phase A prompt texts) | [docs-check.txt](../evidence/final/docs-check.txt) |

## Model (SYNTHETIC data)

PD scorecard 1.1.0 on the out-of-time window of 4,873 applications: AUC 0.7934 (95 % CI 0.7778 to 0.8076), KS 0.4683,
Brier 0.1284, calibration slope 0.9730. The gradient-boosting challenger reaches AUC 0.8013 and is not served. Version
1.0.0 failed the fairness gate (age-band adverse impact ratio 0.7178); 1.1.0 passes on all three synthetic attributes.
Node reproduces Python's scores within 1e-9 on 200 golden rows, and its features within 1e-12 on 205 rows. Retraining
reproduces the model byte for byte on the same platform. These numbers show that the pipeline works; they say nothing
about real-world power ([model card](../model-cards/0001-credx-pd-scorecard.md)). No model serves until the owner
approves one (DECISIONS-PENDING 24).

## Test integrity

Measured with `git diff 3c900c3 de10ce5` over every test folder:

- Skips, `.only`, `.todo`, `xit` and suppressions added: 0. The five matching lines are fixtures inside the
  type-escape scanner's own test and the scanner's pattern.
- Assertions removed: 0. One expected phone number changed to the synthetic `+910000000000` the fixtures now use
  (hard rule 4). One test added during the audit remediation was corrected from byte equality to 1e-12, because
  Linux and Windows libm differ in the last bit; the round-3 audit judged that a correction, not a weakening.
- Test lines: 14,483 added, 7 removed; 732 `expect(` lines added in JavaScript, 153 assertions in Python.
- Thresholds only raised: api coverage 90 to 95 % lines with a new 90 % branch gate; `max-lines` 400 to 250;
  type-escape ceilings to 0; mutation break 95, kept when the new scoring code first scored 94.72 % (tests were
  added); mutmut floor 0.89; k6 latency limits set from measurements.

## Commits and CI

44 commits on `main` from the baseline to `de10ce5`, plus this report's documentation commit. History is linear and
was never force-pushed. Every red `main` was fixed by the next commit:

| Red run | Commit | Cause | Fixed by |
|---|---|---|---|
| 49395721529 | b93bcab | e2e: the persistence check raced the store restart and the rate limit | b1b065a |
| 49500779036 | 4a2f5b2 | security: gitleaks false positive in an audit probe file; e2e hit the auth rate limit | b0e432b |
| 49510335076 | 117fb82 | worker had no health check | 2d0f9cf |
| 49511999718 | d43931d | in-flight chaos test got 500 on an unclassified pg message | bf20ede |
| 49515284515 | f05e80e | two lint errors | 76b8b13 |
| 49579898996 | a16bd3f | gitleaks: k6 evidence stored synthetic users' access tokens (DECISIONS-PENDING 23) | 08b517e |
| 49599644173 | a0d7322 | bare `pytest` could not import the package | 75f203d |
| 49741479879 | adc838f | new fixture test compared bytes across platforms | de10ce5 |

Green runs on the final commits: 49628890482 (19f966b), 49667649261 (0127f9b), 49743468124 (de10ce5).

## Gate verdicts

All audits ran as subagents of the building session, not fresh sessions (independence caveat, DECISIONS-PENDING 22).

| Gate | Round 1 (`19f966b`) | Round 2 (`0127f9b`) | Round 3 (`de10ce5`) |
|---|---|---|---|
| Phase 1 (SDE-1 quality) | FAIL (3 S1), remediated | PASS at `b0e432b` | — |
| Gate 2 (SDE-2) | FAIL: 2 S1 (cursor 500, outbox order) | FAIL: 2 S1 (more cursor dates; quadratic PDF scan introduced by the fix) | **FAIL: 1 S1** (PDF scan still super-linear) |
| Gate 3 (SDE-3) | PASS (0 S1) | PASS | PASS |

Reports: [round 1](../evidence/final/audit/audit-report.md), [round 2](../evidence/final/audit/round-2-audit-report.md),
[round 3](../evidence/final/audit/round-3-audit-report.md), [remediation](../evidence/final/audit/remediation.md).
Fixed and verified across the rounds: cursor validation (609 crafted cursors, no 5xx), per-aggregate outbox order
with several relays, an audit chain that must reach its head, the idempotency lock owner, atomic rate-limit expiry,
feature parity and version checks, the fairness refusals, and the key-rotation runbook.

## Open items and owner tasks

| Item | Owner action |
|---|---|
| **DECISIONS-PENDING 26: R3-F-01 (S1)** | Fix the PDF scanner (the audit's suggestion is in [remediation.md](../evidence/final/audit/remediation.md)), disable PDF upload, or move the scan off the request path, before any deployment; then re-audit Gate 2 in a fresh session |
| DECISIONS-PENDING 27: R3-F-02, R3-F-03 (S2) | Object-stream bypasses; fairness gate on numeric-coded attributes |
| DECISIONS-PENDING 25: row-level security (S2) | Schedule RLS as the next SDE-2 item |
| DECISIONS-PENDING 24 | RISK_MANAGER: approve, keep in shadow, or reject PD scorecard 1.1.0 |
| DECISIONS-PENDING 22 | Re-run the gate audits in a fresh session, or accept the subagent audits |
| DECISIONS-PENDING 23 | Accept the fix-forward of the token incident, or rewrite history (repository-owner task) |
| ADR-0016, 0018, 0019, 0020, 0021 | Accept or reject (all Proposed) |
| DECISIONS-PENDING 15, 16, 17 | Toolchain packages, PA-F-24 grant restriction, PA-F-20 blueprint export |
| Branches `sde-1` and `autopilot` | Delete (repository settings are owner tasks) |
| Password hashing | bcrypt (ADR-0013) versus argon2id: owner decision |
| NFR-PERF-01 at 50 requests/s per pod | Needs several load-generator IPs or seeded users ([capacity note](../operations/capacity.md)) |
| Other S3 items | [remediation.md](../evidence/final/audit/remediation.md), "Left open" and round 3 |

## Self-rating

The ratings come from the code, tests and evidence, and agree with the round-3 audit:

- **SDE-1: 9/10.** Strict, typed and declarative routes, strict input, the tenant taken from the verified token,
  the isolation suite over every route, orgId-first fitness tests, zero type escapes, and every structure gate
  enforced in CI. Short of 10 because the audits were not run in fresh sessions.
- **SDE-2: 6/10.** Idempotency, optimistic concurrency, the outbox (now ordered across relays), audit-chain
  verification, rate limits with fallback, cursor pagination, money property tests, Stryker at 97 %, k6 smoke and
  strict, metrics and OpenAPI from Zod are all built and tested. But the upload path still has a denial of service
  (R3-F-01) that three rounds did not close, object-stream bypasses remain, and RLS is not enabled. The target of
  10/10 was **not met**.
- **SDE-3: 7/10.** Classic ML end to end on synthetic data, with out-of-time and walk-forward validation,
  calibration, a cost threshold, PSI, a fairness gate that really rejected 1.0.0, a Node scorer matching Python to
  1e-9, a SHA-256 registry with refusal, rollback and shadow, drift, a model card, a mutmut floor, chaos tests,
  key rotation, fitness tests, SLOs, runbooks and a capacity note. The external-data fairness gap (R3-F-03),
  latency-free chaos tests and the unmeasured 50 requests/s target keep it under the 8/10 target.
