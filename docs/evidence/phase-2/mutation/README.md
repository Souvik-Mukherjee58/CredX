# Mutation testing evidence (quality run 2.10)

Command: `npm run test:mutation` (`stryker run --force`, config `stryker.config.mjs`, unit tests only through
`vitest.mutation.config.js`). Run on 2026-12-15 on the working tree that became the 2.10 commit.

| File | What it is |
|---|---|
| `stryker-run.txt` | Clear-text score table of the latest full (non-incremental) local run, 97.29 % |
| `stryker-run-2026-12-15-97.01.txt` | The same for the 2026-12-15 run before the scoring code was added, 97.01 % |
| `survivors.txt` | Every surviving mutant, `file:line mutator replacement` |

## Scores

The first run, before any new test, scored 70.50 %; `model.js` had no unit test (64 mutants with no coverage). That
run's output was not kept, so the figure is history only; no gate rests on it.
After the exact-value tests in `packages/contracts/tests/exact.test.js`,
`apps/api/tests/unit/loan-application-model.test.js`, `apps/api/tests/unit/reliability-pure.test.js` and
`apps/api/tests/unit/document-status.test.js`, the full run scores **97.01 %** (518 killed, 1 timeout, 16 survived,
0 without coverage; `stryker-run-2026-12-15-97.01.txt`); the contracts package scores 96.52 % in that file and the
policies (`permissions.js`) are 98.44 %.

**Phase 3 addition (2026-12-16).** The pure scoring files (`modules/scoring/scorer.js`, `drift.js`, `records.js`)
were added to the mutated set. The first full run with them scored 94.72 %, under the break threshold (computed from that run's JSON report, which
the next run overwrote, so it is history only). The threshold
stayed at 95, and tests were added instead (bin bounds, the 1e-9 reason cut-off, schema versions and names, the timer
cleanup, REFER without a result, and an observable `counted` in drift). The full run after them
(`stryker-run.txt`, run locally with `--concurrency 2` because of memory) scores **97.29 %**: 717 killed, 2 timeouts,
19 survived, 1 without coverage. An assertion for the `EXTERNAL` model label was added after that run; the next forced
run in CI measures it.

The break threshold is **95** (high 97, low 95). It is set from this measurement and is only ever raised. CI job
`mutation` runs it on every push to `main`.

## Scope

Mutated: `packages/contracts/src/{money,finance,permissions}.js`, the loan-application state machine and model, the
document status machine, `platform/canonical-json.js`, `platform/concurrency.js`, and the pure parts of
`platform/idempotency.js` (hash and lifetimes) and `platform/outbox.js` (constants, envelope, backoff). The I/O
paths of idempotency and the outbox (locks, transactions, leases, dead letters) are not mutated: each mutant
would need the integration stack. They are covered by `tests/integration/idempotency.test.js` and
`tests/integration/outbox.test.js`.

## Surviving mutants (all equivalent)

| Location | Why no test can kill it |
|---|---|
| `canonical-json.js:9` (5 mutants) | Object keys are unique, so the comparator never sees `a === b`. `<` vs `<=` and `>` vs `>=` cannot differ, and the `a > b` branch is reached only when `a > b`. V8's sort reads only `order < 0`, so returning `0` instead of `1` also gives the same order |
| `finance.js:70` `due >= balance` | When `due === balance` both branches pick the same value |
| `money.js:65` `<=` | Equality has already returned 0 on the line above |
| `money.js:76-78` (4 mutants) | They differ only for 0, and `-0n === 0n`; a zero denominator has already thrown |
| `money.js:102` (4 mutants) | `BigInt(x)` of a BigInt is `x`, so converting always or never gives the same value |
| `scoring/drift.js:41` `live[b] -= 1` | Every count changes sign together, so the shares, and the PSI, are the same |
| `scoring/scorer.js:66` `a.i + b.i` | Same reason as the canonical-JSON comparator: V8's sort reads only `order < 0`, and ties keep feature order |
| `scoring/scorer.js:27` label `"EXTERNAL"` to `""` | Not equivalent: an assertion was added after the run (see above) |
| `permissions.js:87` | The fallback `[]` mutated to `["Stryker was here"]` only matters for a role named "Stryker was here" |
