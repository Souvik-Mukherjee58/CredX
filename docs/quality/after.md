# Quality run: after

Final report of the 2026-12-15/16 quality run, compared with the [baseline](baseline.md) (commit `3c900c3`).
Measured at commit `19f966b` on `main`, CI run 49628890482 (all six jobs green). Every number comes from a command
whose output is saved under [docs/evidence/final/](../evidence/final/) or the phase evidence folders linked below.

## Baseline versus after

| Measure | Baseline (`3c900c3`) | After (`19f966b`) | Source (after) |
|---|---|---|---|
| Source files / lines (api, web, contracts) | 52 / 5,726 | 112 / 8,697 | [metrics.json](../evidence/final/metrics.json) |
| Vitest files / tests (unit, integration, security, contract, resilience, journeys, web) | 16 / 107 | 58 / 411, all passed | [vitest-coverage.txt](../evidence/final/vitest-coverage.txt) |
| Python tests (`intelligence/`) | none | 34 passed | [ci-ml-49628890482.txt](../evidence/final/ci-ml-49628890482.txt) |
| Playwright tests | 1 | 4 passed (journey, axe on every page, security headers, no readable token) | [playwright.txt](../evidence/final/playwright.txt) |
| Coverage, all included files: lines / branches / functions / statements | 96.34 / 86.68 / 94.91 / 94.29 % | 97.55 / 90.98 / 94.73 / 95.94 % (web app now included) | [vitest-coverage.txt](../evidence/final/vitest-coverage.txt) |
| Coverage, `apps/api/src`: lines / branches | not reported separately | 98.45 / 91.95 % (gate 95 / 90) | [coverage-by-package.txt](../evidence/final/coverage-by-package.txt) |
| Coverage, money and finance | 100 % lines and functions | 100 / 100 / 100 % (lines, branches, functions) | same |
| Coverage, web api, hooks and forms | not measured | 99.48 % lines, 89.61 % branches | same |
| Type escapes: loose / casts / suppressions | 57 / 21 / 0 | 0 / 0 / 0 (ceiling 0, enforced) | [check-types.txt](../evidence/final/check-types.txt) |
| Files over 250 lines | 4 (cap was 400) | 0 (cap 250, enforced) | [check-arch.txt](../evidence/final/check-arch.txt), [lint.txt](../evidence/final/lint.txt) |
| Functions over 4 parameters | 2 | 0 (max-params 4, enforced) | [lint.txt](../evidence/final/lint.txt) |
| Console calls in source | 1 | 0 (no-console, enforced) | [metrics.json](../evidence/final/metrics.json) |
| Import cycles (madge) | 0 | 0 (CI gate) | [check-cycles.txt](../evidence/final/check-cycles.txt) |
| Layer rules (dependency-cruiser) | not configured | 0 violations, 10 rules (CI gate) | [check-deps.txt](../evidence/final/check-deps.txt) |
| Duplication (jscpd) | 3 clones, 36 lines (0.63 %) | 3 clones, 30 lines (0.35 %) (gate 1 %) | [check-dup.txt](../evidence/final/check-dup.txt) |
| Mutation score (Stryker) | not measured | 97.43 % in CI (first measurement 70.50 %); break 95 | [ci-mutation-49628890482.txt](../evidence/final/ci-mutation-49628890482.txt), [mutation evidence](../evidence/phase-2/mutation/README.md) |
| Mutation kill rate, Python (mutmut) | not measured | 0.8916 (740/830); floor 0.89 | [ci-ml-49628890482.txt](../evidence/final/ci-ml-49628890482.txt), [ML evidence](../evidence/phase-3/ml/README.md) |
| Load, CI strict (12 requests/s, 60 s steady) | not measured | list p95 6.48 ms, create p95 11.77 ms, login p95 270.18 ms, 0 % errors | [ci-load-strict-49628890482.txt](../evidence/final/ci-load-strict-49628890482.txt) |
| CI jobs on `main` | 4 (static, integration, security, e2e) | 6 (adds mutation and ml; e2e adds k6 smoke and strict) | [ci-run-49628890482.json](../evidence/final/ci-run-49628890482.json) |
| Docs checker | 0 errors, 20 warnings | 0 errors, 20 warnings (the same Phase A prompt texts) | [docs-check.txt](../evidence/final/docs-check.txt) |

## Model (SYNTHETIC data)

PD scorecard 1.1.0, out-of-time window of 4,873 applications: AUC 0.7934 (95 % CI 0.7778 to 0.8076), KS 0.4683, Brier
0.1284, calibration slope 0.9730. The gradient-boosting challenger reaches AUC 0.8013 and is not served. Version 1.0.0
failed the fairness gate (age-band adverse impact ratio 0.7178); 1.1.0 passes on all three synthetic attributes. Node
reproduces Python within 1e-9 on 200 golden rows, and retraining reproduces the model byte for byte. These numbers
show that the pipeline works; they say nothing about real-world power. See the
[model card](../model-cards/0001-credx-pd-scorecard.md).

## Test integrity

Measured with `git diff 3c900c3 HEAD` over every test folder:

- Skips, `.only`, `.todo`, `xit` and suppressions added: 0. The five matching lines are fixtures inside the
  type-escape scanner's own test and the scanner's pattern.
- Assertions removed: 0. One assertion changed its expected phone number to the synthetic `+910000000000`, which the
  fixtures now use (hard rule 4); it asserts the same thing.
- Test lines: 9,441 added, 7 removed; 688 `expect(` lines added.
- Thresholds only raised: api coverage 90 to 95 % lines with a new 90 % branch gate; `max-lines` 400 to 250;
  type-escape ceilings to 0; mutation break 95 (set after the first measurement, never lowered when the scoring code
  scored 94.72 %: tests were added); mutmut floor 0.89; k6 latency limits set from measurements.

## Commits and CI

32 commits on `main` since the baseline, linear, never force-pushed. Every red `main` was fixed by the next commit:

| Red run | Commit | Cause | Fixed by |
|---|---|---|---|
| 49395721529 | b93bcab | e2e: the persistence check raced the store restart and the rate limit | b1b065a |
| 49500779036 | 4a2f5b2 | security: gitleaks false positive in an audit probe file; e2e hit the auth rate limit | b0e432b |
| 49510335076 | 117fb82 | worker had no health check | 2d0f9cf |
| 49511999718 | d43931d | in-flight chaos test got 500 on an unclassified pg message | bf20ede |
| 49515284515 | f05e80e | two lint errors | 76b8b13 |
| 49579898996 | a16bd3f | gitleaks: k6 evidence stored synthetic users' access tokens (DECISIONS-PENDING 23) | 08b517e |
| 49599644173 | a0d7322 | bare `pytest` could not import the package | 75f203d |

Green runs after the last fix: 49607536713 (75f203d) and 49628890482 (19f966b).

## Gate verdicts

GATE_VERDICTS_PLACEHOLDER

## Open items and owner tasks

| Item | Owner action |
|---|---|
| DECISIONS-PENDING 22 | Re-run the gate audits in a fresh session, or accept the subagent audits |
| DECISIONS-PENDING 24 | RISK_MANAGER: approve, keep in shadow, or reject PD scorecard 1.1.0; until then every score is REFER |
| DECISIONS-PENDING 23 | Accept the fix-forward of the token incident, or rewrite history (repository-owner task) |
| ADR-0016, 0018, 0019, 0020, 0021 | Accept or reject (all Proposed) |
| DECISIONS-PENDING 15, 16, 17 | Toolchain packages, PA-F-24 grant restriction, PA-F-20 blueprint export |
| Branches `sde-1` and `autopilot` | Delete (repository settings are owner tasks) |
| Password hashing | bcrypt (ADR-0013) versus argon2id: owner decision |
| NFR-PERF-01 at 50 requests/s per pod | Needs several load-generator IPs or seeded users ([capacity note](../operations/capacity.md)) |
| Deployment-dependent SLOs | Monthly availability and burn rate need a deployment (none in this run) |

## Self-rating

SELF_RATING_PLACEHOLDER
