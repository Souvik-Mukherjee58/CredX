# Remediation of the Gate 2 and Gate 3 audit (round 1)

Round 1 ([audit-report.md](audit-report.md)) audited `19f966b`: Gate 2 FAIL (2 S1), Gate 3 PASS (0 S1), 9 S2 and 13 S3.
Each fix below was verified locally: every static gate, all 427 Vitest tests, 35 Python tests, Playwright, and k6
smoke and strict. CI results are recorded in [after.md](../../../quality/after.md).

| Finding | Severity | Fix | Commit | Test that proves it |
|---|---|---|---|---|
| G2-F-01 crafted cursor gives 500 | S1 | `decodeCursor` accepts only an exactly round-tripping ISO timestamp and a UUID id | c56cedc | `tests/integration/pagination.test.js`: four new tamper cases (number as date, Feb 30, short date, non-UUID id) are 400 on every list |
| G2-F-02 outbox order across retries and dead letters | S1 | `claim` skips a row while an earlier event of the same aggregate is in backoff, leased elsewhere, or dead-lettered and not replayed | 3144c93 | `tests/integration/outbox.test.js` "G2-F-02 …": both tests fail on the old `claim` and pass on the new one |
| G2-F-03 deleted newest audit events undetected; platform chain unchecked | S2 | Verification reads the head first and must end at its seq and hash; `verify-audit.js` adds the platform chain | 7c10ae0 | `tests/security/audit-chain.test.js`: tail deletion breaks at the first missing seq; platform chain verified |
| G2-F-04 PDF scan bypass through `/ObjStm` | S2 | Every Flate stream is inflated (64 MB budget) and scanned; bombs and unreadable streams are refused | 7f26022 | `tests/integration/document-limits.test.js` "G2-F-04 …": active content and pages inside object streams, bomb, unreadable stream, clean compressed PDF |
| G2-F-05 numbers without saved output | S2 | The 97.01 % run is saved; 70.50 % and 94.72 % are labelled as history with no saved output, and no gate rests on them | 0127f9b | `docs/evidence/phase-2/mutation/` |
| G2-F-06 no row-level security | S2 | Not built in this run. The misleading comment is corrected and the gap recorded for the owner | c56cedc, 0127f9b | DECISIONS-PENDING 25 |
| G2-F-07 lock released without owner check | S3 | Compare-and-delete in one Redis script | f301514 | Existing idempotency suite |
| G2-F-08 INCR and EXPIRE not atomic | S3 | One MULTI with `EXPIRE … NX` | f301514 | Existing rate-limit and Redis-down suites |
| G2-F-09 `/metrics` on a published port | S3 | Compose binds the API port to 127.0.0.1 | f301514 | — |
| G2-F-11 later pushes cancel CI on main | S3 | `cancel-in-progress` is false on `main` | f301514 | — |
| G2-F-13 lint runs out of memory at the default heap | S3 | The lint script runs ESLint with a 4 GB heap | f301514 | `npm run lint` exit 0 |
| G3-F-01 no Node and Python feature parity; feature version unchecked | S2 | `transformFeatures` mirrors `features.build`; a model with another feature version is refused at load | 9241761 | `tests/unit/scoring/scorer.test.js` parity on 205 Python rows within 1e-12; `registry.test.js` version refusal |
| G3-F-02 fairness gate skipped on CSV data | S2 | Training without protected attributes exits 2 | 9241761 | `intelligence/tests/test_pipeline.py::test_training_on_a_csv_without_protected_attributes_is_refused` |
| G3-F-03 key-rotation runbook missing | S2 | Runbook section "Master-key rotation" | 0127f9b | `docs/operations/runbooks.md` |
| G3-F-04 Python tools not registered | S2 | Register rows for numpy, pandas, scikit-learn, pytest, ruff, mypy, mutmut and the CI image | 0127f9b | `docs/architecture/dependency-register.md` |
| G3-F-05 "before" mutmut row without output | S2 | Stats file saved | 0127f9b | `docs/evidence/phase-3/ml/mutmut-cicd-stats-before-exact-tests.json` |
| G3-F-07 registry CLI writes before checking | S3 | The models it would serve are loaded before the write | 9241761 | `registry.test.js` "G3-F-07 …": the refused activation leaves the file unchanged |
| G3-F-11 out-of-time window used for remediation | S3 | Stated in the model card's limitations | 9241761 | — |

## Left open (recorded, not fixed)

| Finding | Severity | Why |
|---|---|---|
| G2-F-06 row-level security | S2 | Needs a reviewed migration and a role design for the platform-wide readers (DECISIONS-PENDING 25) |
| G2-F-10 OpenAPI responses hand-written | S3 | Requests are generated and the contract tests check every response; generating responses is follow-up work |
| G2-F-12 load limits about three times the worst measurement; 50 requests/s unmeasured | S3 | Limits are only tightened as more CI runs accumulate; see the capacity note |
| G3-F-06 mutmut scope excludes scorecard, export and reasons | S3 | Those paths are covered by the 1e-9 golden and parity tests; widening mutmut changes the measured floor and needs a new run |
| G3-F-08 unhandled-error log keeps the message | S3 | An existing test requires the message for operators. Inputs are validated before the database, which closes the reported path (G2-F-01) |
| G3-F-09 ADR and decision numbering gaps | S3 | Cosmetic; no reference is broken (docs checker) |
| G3-F-10 chaos tests do not inject latency | S3 | Connection cuts are covered; latency and relay-crash injection are follow-up work |
| Other S3 items in the report | S3 | See [audit-report.md](audit-report.md) |

# Remediation of round 2

Round 2 ([round-2-audit-report.md](round-2-audit-report.md)) audited `0127f9b`. Gate 2 FAIL (R2-F-01 and R2-F-02,
both S1), Gate 3 PASS. This time each fix covers the whole class of input, not only the reported examples.

| Finding | Severity | Fix | Test that proves it |
|---|---|---|---|
| R2-F-01 cursor dates PostgreSQL rejects (year 0000, signed and six-digit years) | S1 | A cursor timestamp must match the exact `YYYY-MM-DDTHH:MM:SS.mmmZ` form, round-trip, and have a year from 1970 to 9999. As defence in depth, any PostgreSQL data exception (SQLSTATE class 22) maps to 400, not 500 | `pagination.test.js`: seven more tamper cases (year 0000, -000001, +010000, +275760, 1969, no milliseconds, offset form) are 400 on every list; `unavailable.test.js` class-22 classification |
| R2-F-02 quadratic PDF scan | S1 | `pdf-scan.js` reads object headers, `stream`, `endstream` and `endobj` in one forward regex pass (no backward or forward re-scans), and caps the number of streams at 20,000 | `document-limits.test.js`: 20 MB of `stream\n`, of `1 0 obj ` and of `stream\nendstream\n` each scan in under 3 s; more than 20,000 streams is refused |
| R2-F-03 object streams under other filters, abbreviations, chains, predictors, indirect values, `(obj)` strings | S2 | Fail closed. An object stream is accepted only when it is unfiltered or plain `/FlateDecode` with one direct filter and no `/DecodeParms`. An indirect `/Filter` or `/Type` is refused. The dictionary starts at the object's first header, so a header-like string inside it cannot hide `/ObjStm`. `/RichMedia` and `/XFA` added | `document-limits.test.js`: one test per filter case (ASCIIHex, ASCII85, LZW, RunLength, `/Fl`, a chain, a predictor, an indirect filter), indirect `/Type`, and the `(1 0 obj)` string |
| R2-F-04 ordering with more than one relay | S2 | Relay claims run under a transaction-scoped PostgreSQL advisory lock, so a second relay's claim waits and then sees the first relay's leases | `outbox.test.js` "R2-F-04 …": fails on the old claim, passes on the new one |
| R2-F-05 parking behind dead letters undocumented | S3 | ADR-0020 and the runbook describe it | — |
| R2-F-06 local API image not built from HEAD | S3 | The image is rebuilt from the commit after the push (when Docker Hub is reachable) | — |
| R2-F-07 "96.20 %" with no saved output | S3 | Replaced with the 96.52 % in the saved file | `docs/evidence/phase-2/mutation/` |
| R2-F-08 fairness gate with an empty attributes file | S3 | Refused like a missing one | `test_pipeline.py::test_a_protected_file_without_attribute_columns_is_refused` |
| R2-F-09 parity fixture edge rows from no committed code | S3 | `credx_ml/feature_golden.py` generates the whole fixture | `test_pipeline.py::test_feature_golden_generator_reproduces_the_committed_fixture` (same cases and strings, numbers within 1e-12: CI on Linux differs from the Windows-written fixture in the last bit) |
| R2-F-10 CI Python image not pinned | S3 | Pinned by digest in CI and the register | — |
| R2-F-11 CLI imports the registry module directly | S3 | Imports go through `scoring/index.js` | — |

Still open: G2-F-06, row-level security (DECISIONS-PENDING 25), and the round-1 S3 items listed above as left open.

# Round 3 and the stop condition

Round 3 ([round-3-audit-report.md](round-3-audit-report.md), commit `de10ce5`) confirmed R2-F-01 (cursor: 609 crafted
cursors, no 5xx) and R2-F-04 (advisory lock). Gate 3 passes. **Gate 2 failed for the third time**, on R3-F-01, so the
run stopped under its stop condition ("the same gate fails 3 audit rounds"), and no fourth round was attempted.

**Corrections to round 2 above.** Two claims in the round-2 table were wrong, and round 3 refuted both:

- The PDF scan is **not linear**. With one object header, many names and many streams, each stream re-reads the
  whole prefix (R3-F-01, S1). One 67 KB upload took 7.66 s on the running stack and blocked the API for every tenant.
  The timing test covered only inputs whose dictionaries never grow.
- The object-stream check is **not fully fail-closed**. A `/Type` inside a string or nested dictionary, `(endobj)` or
  `(stream\n)` inside a string, a space after `stream`, or a comment in an object header still hide active content
  (R3-F-02, S2). `/OpenAction` and `/AA` are not flagged.

Open findings from round 3 (owner decisions in DECISIONS-PENDING 26 and 27):

| Finding | Severity | Status |
|---|---|---|
| R3-F-01 super-linear PDF scan (denial of service through upload) | S1 | **Open.** Suggested fix: end a dictionary at the first `stream` after its header and reset it, parse each dictionary once, cap dictionary length, add a growing-dictionary timing test. Until then, consider disabling PDF upload or moving the scan off the request path |
| R3-F-02 object-stream check bypasses | S2 | Open. Suggested fix: a real tokenizer (strings and nesting) or a vetted parser |
| R3-F-03 fairness gate passes on numeric-coded or unmatched attributes | S2 | Open (code from before this run; the shipped synthetic attributes are strings, so model 1.1.0 is unaffected) |
| R3-F-04 class-22 errors become 400 with no log | S3 | Open |
| R3-F-05 multi-tenancy.md said RLS is on from SDE-2 | S3 | Fixed in the final documentation commit (the layer is marked planned, not enabled) |
