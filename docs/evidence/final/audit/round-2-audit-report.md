# Gate audit, round 2: Gate 2 (SDE-2) and Gate 3 (SDE-3)

- **Auditor:** a subagent of the building session, not a fresh session. Independence caveat: engineering-gates.md asks
  for a fresh session (DECISIONS-PENDING 22). The owner should re-run this audit in a fresh session or accept it with a
  dated note.
- **Date:** 2026-12-16
- **Commit audited:** `0127f9b93a43f284da8b747c5fe416ff16847b34` (`0127f9b`, branch `main`, HEAD). Remediation commits
  checked: c56cedc, 3144c93, 7c10ae0, 7f26022, 9241761, f301514, 0127f9b. Round 1: [audit-report.md](audit-report.md)
  (`19f966b`). Remediation list: [remediation.md](remediation.md) (untracked in the working tree at audit time).
- **CI on that commit:** run 49667649261, checked read-only with `gh run view`. headSha 0127f9b, conclusion success;
  the static, ml, integration, security, mutation and e2e jobs all succeeded.
- **Method:** I read every diff since `19f966b` and the code around it. I re-ran the allowed gates and the four
  integration files that hold the new tests. I probed the fixes with crafted inputs: against the local compose stack
  (cursor), and against the HEAD `pdf-scan.js` module from a scratch script outside the repository (PDF). Apart from
  this report, I changed no file in the repository.

## Commands run by the auditor

| Command | Result |
|---|---|
| `npm run lint` | exit 0 (the script now sets a 4 GB heap; G2-F-13 fixed) |
| `npm run check:types` | `files=112 looseType=0 cast=0 suppression=0` |
| `npx vitest run --project unit` | 22 files, 159 tests passed |
| `npx vitest run --project integration` on `pagination`, `outbox`, `security/audit-chain`, `document-limits` | 4 files, 43 tests passed |
| `gh run view 49667649261` | headSha 0127f9b, success, all 6 jobs success |
| `git diff 19f966b HEAD` scanned for `.skip/.only/.todo/xit/xdescribe/eslint-disable/@ts-ignore/@ts-expect-error/istanbul ignore/v8 ignore/noqa/type: ignore/pytest.mark.skip/skipIf` | No added marker in code or tests (hits only in the evidence text that quotes the list) |
| `git diff 19f966b HEAD` on `stryker.config.mjs`, `vitest.config.js`, `load-tests/thresholds.json`, `intelligence/tools/mutation_floor.py`, `intelligence/pyproject.toml` | Unchanged: no threshold lowered |
| `psql`: `'<v>'::timestamptz` for year-0, negative and 6-digit-year ISO strings | All rejected (22008 / 22007), although each passes the new JS round-trip check |
| Synthetic org on the local stack (`example.com` owner); `GET /api/v1/loan-applications?cursor=<crafted>` | **500 INTERNAL_ERROR** for `0000-01-01T…`, `-000001-01-01T…`, `+010000-01-01T…`, `+275760-09-13T…` (both sort orders, 8 of 8); 400 for `2026-02-30`; 200 for a valid date. The container's `db.js` and `outbox.js` are byte-identical to HEAD |
| `scanPdf` on a 560 KB file of repeated `stream\n` | 20 000 streams 1.5 s, 40 000 streams 5.7 s, 80 000 streams 23.4 s (quadratic) |
| `scanPdf` on seven crafted object streams holding `/Type /Page` and `/JavaScript` | Only the plain `/FlateDecode` case is caught; six encodings pass with `activeContent: []`, `pages: 0` (see R2-F-03) |
| `redis-server --version` in `credx-redis-1` | 7.4.7 (`EXPIRE … NX` needs at least 7.0) |

## Status of the round 1 findings

| Finding | Round 1 | Round 2 status | Notes |
|---|---|---|---|
| G2-F-01 crafted cursor gives 500 | S1 | **Not fixed (reopened as R2-F-01, S1)** | The four new cases are now 400. Other dates that pass the JS check still give 500 |
| G2-F-02 outbox order across retries and dead letters | S1 | **Fixed for one relay** | SQL is correct: both NOT EXISTS conditions compare `(created_at, id)` within `(aggregate_type, aggregate_id)`. The dead letter keeps its original `created_at`, so it blocks its successors. A replay re-inserts the event with its original id and time, and it sorts first. A second death resets `replayed_at` through the merge. Both new tests fail on the old `claim`. A multi-relay race remains (R2-F-04, S2) |
| G2-F-03 audit tail deletion; platform chain | S2 | **Fixed** | The head is read first, and the walk is bounded `seq <= last_seq` and must end at `last_seq`/`last_hash`. Each READ COMMITTED statement takes a new snapshot, and a head row commits together with its events, so a concurrent append is never reported as a break. Missing head means invalid. `verify-audit.js` adds the platform chain. Tests cover tail deletion and the platform chain |
| G2-F-04 PDF `/ObjStm` bypass | S2 | **Not fixed (R2-F-03, S2)**, and a new regression (R2-F-02, S1) | Only streams whose dictionary literally names `FlateDecode` are inflated |
| G2-F-05 numbers without output | S2 | Fixed, one residual (R2-F-07, S3) | 97.01 % run saved; 70.50 % and 94.72 % are labelled as history |
| G2-F-06 no RLS | S2 | **Open, honestly recorded** | DECISIONS-PENDING 25 and the `db.js` comment are accurate. `multi-tenancy.md` still states RLS "from SDE-2" |
| G2-F-07 lock released without owner check | S3 | Fixed | A Lua compare-and-delete with the request id |
| G2-F-08 INCR/EXPIRE not atomic | S3 | Fixed | `MULTI INCR, EXPIRE NX`; the INCR error is checked; Redis 7.4 |
| G2-F-09 `/metrics` on a public port | S3 | Fixed | Compose binds `127.0.0.1:3000` |
| G2-F-10 OpenAPI responses hand-written | S3 | Open, recorded | |
| G2-F-11 CI cancels runs on main | S3 | Fixed | `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}` |
| G2-F-12 loose load limits; 50 rps unmeasured | S3 | Open, recorded | |
| G2-F-13 lint out of memory | S3 | Fixed | |
| G3-F-01 feature parity, feature version | S2 | **Fixed**, residual (R2-F-09, S3) | `transformFeatures` mirrors `features.build` term by term (clip 5 / 1.5, floor 0, log of max(income, 1), employment normalised); parity within 1e-12 on 205 rows. `loadVerified` refuses another `featureVersion` |
| G3-F-02 fairness skipped on CSV | S2 | **Fixed** for the reported path, residual (R2-F-08, S3) | Exit 2 when `--protected` is missing; tested |
| G3-F-03 key-rotation runbook | S2 | Fixed | Preconditions, dry run, canary, execute, verify, remove the old key, recovery |
| G3-F-04 Python tools not registered | S2 | Fixed, residual (R2-F-10, S3) | Rows for numpy, pandas, scikit-learn, pytest, ruff, mypy, mutmut and the image |
| G3-F-05 "before" mutmut row | S2 | Fixed | The stats file gives 668/830 = 80.48 %, as stated |
| G3-F-06 mutmut scope | S3 | Open, recorded | |
| G3-F-07 registry CLI writes before checking | S3 | Fixed, residual (R2-F-11, S3) | Active and shadow are loaded with `loadVerified` before `writeRegistry`; tested (file unchanged) |
| G3-F-08 unhandled-error log keeps the message | S3 | Open, recorded | The worker now logs `code`, not `message`. The log-site description was widened to match the code (an honest description, not a weakened check: the test does not assert descriptions) |
| G3-F-09 ADR/decision numbering | S3 | Open, recorded | |
| G3-F-10 chaos without latency | S3 | Open, recorded | |
| G3-F-11 out-of-time window used for selection | S3 | Fixed | Stated in the model card's limitations |

## Findings (round 2)

Severity: S0 critical, S1 high (a gate criterion not met, or a correctness bug in a gated item), S2 medium, S3 low.

### Gate 2 (SDE-2)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| R2-F-01 | **S1** | 2.7 cursor pagination (tamper); G2-F-01 reopened | `apps/api/src/platform/db.js:69-72` (`isIsoTimestamp`), :79-82 | The round-trip check `new Date(Date.parse(v)).toISOString() === v` accepts every ISO string V8 can produce. That includes year `0000` and the signed 6-digit years (`-000001-…`, `+010000-…`, up to `+275760-09-13…`). PostgreSQL rejects all of them (22008 "date/time field value out of range", 22007 "invalid input syntax", "time zone displacement out of range"). The error handler does not map these codes, so the answer is **500**. Reproduced 8 of 8 on `/loan-applications` against the local stack, whose `db.js` is identical to HEAD. The same `paginate` serves all 7 cursor lists. The new tamper cases test only the four round-1 inputs. (The regex suggested in round 1 would also have let year `0000` through.) | Require `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/` plus the round trip, and a year from 0001 to 9999. Better still, bound the timestamp to a sane range (for example, from 2000 to now plus one day). Add year 0, negative-year and extended-year cases to the `it.each`. As defence in depth, map SQLSTATE class 22 to 400 in `toAppError` |
| R2-F-02 | **S1** | 2.8 document limits; **new regression from 7f26022** | `apps/api/src/modules/documents/pdf-scan.js:38-50` (`flateStreams`), called synchronously in the upload request (`documents.service.js` `assertSafePdf`) | For every `stream\n` match, the scanner runs `text.lastIndexOf('obj', m.index)` and `text.indexOf('endstream', start)`. Each can scan the whole file, so the scan is O(n²). Measured with the HEAD module: 20 000 / 40 000 / 80 000 streams (140 / 280 / 560 KB) take 1.5 / 5.7 / 23.4 s. The limit is `MAX_UPLOAD_BYTES` = 20 MB (about 2.9 million matches), which extrapolates to hours of CPU. The work is synchronous, so one authenticated upload of a `%PDF` header followed by repeated `stream\n` stalls the API event loop for every tenant. The byte scan before this commit was linear | Parse in one forward pass: find each `obj … stream` pair in order, with a cursor that never moves backwards. Cap the number of streams (for example, 10 000) and refuse beyond it. Add a timing test, for example "a 20 MB adversarial file scans in under 1 s" |
| R2-F-03 | S2 | 2.8 active content and pages; G2-F-04 not closed | `pdf-scan.js:38-50,52-71` | A stream is inflated only if the text between the nearest preceding `obj` and `stream` contains the name `FlateDecode`. With an object stream holding `/Type /Page` and `/S /JavaScript /JS (…)`, every one of these returns `activeContent: []`, `pages: 0`, `refused: null`: (1) `/Filter /ASCIIHexDecode` (ASCII85, LZW and RunLength are the same case); (2) the abbreviated `/Filter /Fl`, which pdf.js accepts for streams; (3) `/Filter [/FlateDecode /ASCIIHexDecode]` (inflated output is still encoded); (4) `/FlateDecode` with `/DecodeParms << /Predictor 12 >>` (PNG Up rows scramble names); (5) an indirect `/Filter 9 0 R`; (6) any string containing `obj` in the dictionary, such as `/T (obj)`, which moves the dictionary start past `/Filter`. The names round 1 asked to add (`/AA`, `/OpenAction` + `/Launch`, `/RichMedia`, `/XFA`) were not added. The new tests cover only plain Flate | Fail closed: refuse any stream whose filter is not exactly plain `/FlateDecode` without `/DecodeParms`, any indirect or abbreviated `/Filter`, and any `/ObjStm` that cannot be decoded; or use a real parser (pdf.js or qpdf in the intelligence service). Find dictionaries by parsing, not with `lastIndexOf('obj')`. Add the missing names, and one test per case above |
| R2-F-04 | S2 | 2.3 outbox; per-aggregate order with more than one relay | `apps/api/src/platform/outbox.js:76-97`; `apps/api/src/worker.js:1-2`; `docs/architecture/10-event-architecture.md:152` | The fix holds for one relay; compose runs one worker. But `worker.js` still says "Several workers are safe", and the new comment speaks of events "leased by another relay". With two relays the guarantee does not hold. Suppose relay A's claim is in flight with an uncommitted UPDATE: it has locked event e₁ of aggregate X inside its 100-row batch, and e₂ of X lies beyond row 100. Relay B's claim skips the locked rows (SKIP LOCKED), and its NOT EXISTS reads e₁ from B's statement snapshot, where e₁ is still unleased and due. So B claims e₂ and publishes it in parallel with, or before, e₁. Doc 10 requires a single relay under `lock:outbox-relay`, and that lock is not built | Either build the `lock:outbox-relay` lease (doc 10 step 1) and correct the `worker.js` comment, or state "one relay only" in `worker.js`, compose and ADR-0020 and enforce it. Add a two-relay concurrency test that holds relay A's transaction open |
| R2-F-05 | S3 | 2.3 outbox; documentation and plan | ADR-0020, doc 10, `docs/operations/runbooks.md:25-35`; migration `20261215000001` | Round 1 asked to decide and document what happens to the successors of a dead letter. The code now parks them until a replay, but neither ADR-0020, doc 10 nor the outbox runbook says so. An operator would see a growing pending count with no explanation. The NOT EXISTS lookups also have no index on `(aggregate_type, aggregate_id, created_at, id)` in `outbox_events` or `outbox_dead_letters` | Document the parking semantics, and add a runbook line ("events behind a dead letter of the same aggregate wait for the replay"). Add the two indexes in an expand-only migration |
| R2-F-06 | S3 | Evidence reproducibility | `credx-api-1` container (image built 2026-12-15T22:38Z) | The running API image holds a `middleware.js` that is not in any commit: its unhandled-error log has `name, code, stack` and no `message`. HEAD logs `message` and `stack`. Evidence gathered against the local stack therefore partly reflects uncommitted code. `db.js` and `outbox.js` in the image match HEAD, so R2-F-01 is unaffected | Rebuild the image from HEAD before collecting local evidence; record the image digest next to the evidence |
| R2-F-07 | S3 | No invented numbers; G2-F-05 residual | `docs/evidence/phase-2/mutation/README.md:19` | "contracts are 96.20 % or more per package" is still there. The saved run shows 96.52 %, so the statement is true, but 96.20 appears in no output | Quote the saved value (96.52 %) |
| G2-F-06 | S2 | Tenant isolation (RLS) | carried | Open, honestly recorded in DECISIONS-PENDING 25. `docs/architecture/multi-tenancy.md:32,74` still describes RLS as an SDE-2 control without pointing to item 25 | Schedule RLS; add a "not yet enabled, see DECISIONS-PENDING 25" note in multi-tenancy.md |
| G2-F-10, G2-F-12 | S3 | carried | | Open, recorded | |

### Gate 3 (SDE-3)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| R2-F-08 | S3 | 3.1 fairness gate; G3-F-02 residual | `intelligence/credx_ml/dataset.py:63-73`, `fairness.py:86-97`, `train.py:170-173` | The refusal checks only `protected is None`. A `--protected` CSV that has only `applicant_id` gives an empty frame: `fairness.report` iterates over no attributes, and `all([])` is True, so `withinLimits` is True and the model passes without any fairness evaluation. Unmatched applicants (left merge) become a NaN group silently | Refuse when the protected frame has no attribute columns or any unmatched rows. Add a test |
| R2-F-09 | S3 | 3.1 serving parity; G3-F-01 residual | `apps/api/tests/fixtures/feature-golden.json`; `train.py` `--feature-golden` writes 200 cases; `scorer.test.js` pins 205 | The 5 edge rows (RETIRED, negative counts, `" salaried "`, income 0.5) come from no committed generator: re-running `train.py --feature-golden` gives 200 rows and the test would fail. Their expected values agree with `features.build` as I read it, but their provenance is not reproducible. No CI step regenerates or checks the fixture. Parity covers the transform only: Node's raw DTI (contract EMI at the product's maximum rate) has no Python counterpart to compare with. That is a design choice, but it should be stated | Generate the edge rows in Python (for example, `feature_cases` with an edge frame) and check the fixture in the `ml` CI job. State the DTI-derivation boundary in doc 09 or the model card |
| R2-F-10 | S3 | Dependencies; G3-F-04 residual | `.github/workflows/ci.yml:124` | `python:3.13.1-slim-bookworm` is registered, but it is still not pinned by digest, as round 1 asked | Pin `@sha256:…` |
| R2-F-11 | S3 | Module boundaries; G3-F-07 residual | `apps/api/scripts/models.js:5-15` | The script still imports `src/modules/scoring/registry.js` directly, not through `scoring/index.js` | Export the registry functions from `index.js` |
| G3-F-06, G3-F-08, G3-F-09, G3-F-10 | S3 | carried | | Open, recorded in remediation.md | |

### New S0 or S1 introduced by the remediation commits

One: **R2-F-02** (quadratic PDF scan, from 7f26022). I found no S0. Other checks of the new code:

- The outbox `claim` uses `FOR UPDATE OF o SKIP LOCKED`, and the subqueries only read, so no new lock-ordering
  deadlock. Starvation is limited to the intended parking behind a dead letter.
- The audit verification is read-only, and it is bounded by the head.
- The idempotency Lua script and the rate-limit MULTI keep the fail-open and fail-closed behaviour; the existing suites
  pass in CI.

### Hard rules on the changed files

| Rule | Result |
|---|---|
| No weakened tests or gates | Clean: no skip, only, todo or suppression added, and no threshold changed. The `log-sites.test.js` change edits a description string only |
| No tokens or PII logged | The worker log moved from `message` to `code` (better). G3-F-08 remains open, as recorded. The auditor's probe printed no token |
| Synthetic fixtures | Yes: `feature-golden.json` is synthetic-model output plus hand-made edge rows (R2-F-09 is about provenance, not realism); outbox, audit and PDF tests use synthetic orgs, PANs and documents |
| Isolation | New repository functions `head` and `chain` are listed as platform-wide in the orgId-first fitness test, with a reason. The tenant verify route still calls the tenant chain only. The platform chain is verified only from the CLI |
| Expand-only migrations | No migration changed |

## Verdicts

- **Gate 2 (SDE-2): FAIL.** 0 S0 and 2 S1 open:
  - R2-F-01: the G2-F-01 fix is incomplete; crafted cursors still give 500.
  - R2-F-02: the G2-F-04 fix introduced a quadratic PDF scan that one upload can use to stall the API.

  G2-F-02 is fixed for the deployed single relay. The other Gate 2 fixes (audit head, idempotency, rate limit,
  metrics port, CI, lint) are correct.
- **Gate 3 (SDE-3): PASS** (0 S0, 0 S1). Every Gate 3 S2 from round 1 is fixed. What remains in Gate 3 is S3.

Counts: S0 = 0. S1 = 2 (both Gate 2). S2 = 3 (R2-F-03, R2-F-04, G2-F-06; all Gate 2). S3 = 13: Gate 2 has 5
(R2-F-05, R2-F-06, R2-F-07, G2-F-10, G2-F-12) and Gate 3 has 8 (R2-F-08 to R2-F-11, G3-F-06, G3-F-08, G3-F-09,
G3-F-10).

## Ratings (0-10, from the code, tests and evidence as they stand at 0127f9b)

- **SDE-1: 9/10.** The foundation remains strong and enforced: declarative access per route, strict Zod input,
  composite tenant keys, field encryption, the error envelope, and a full static gate stack. `npm run lint` now passes
  as written. The point withheld is for the evidence-hygiene items: a container image not built from HEAD, and a
  fixture with no generator.
- **SDE-2: 7/10.** The remediation is mostly good engineering. The outbox `claim` is a correct, well-tested
  single-relay fix with sensible dead-letter parking. The audit verifier is head-aware and race-safe. The lock release
  and rate-limit atomicity are fixed properly. But both "security input" fixes were made against the reported example
  rather than the class. The cursor check still lets through dates that PostgreSQL rejects (500 again). The PDF scan
  still misses six simple encodings, and its new code is quadratic, which turns a document upload into a
  denial-of-service. RLS is still absent (honestly recorded), and the multi-relay ordering claim is not backed.
- **SDE-3: 8/10.** The Gate 3 gaps from round 1 are closed with real tests:
  - Node feature transform parity with Python within 1e-12;
  - a feature-version refusal at model load;
  - a fairness refusal when protected attributes are missing;
  - the registry CLI checks the models before it writes;
  - the key-rotation runbook;
  - the Python toolchain in the register;
  - saved evidence for the mutmut "before" row;
  - the out-of-time caveat in the model card.

  Residuals are minor: an empty protected file still passes, the parity fixture is partly hand-made, and the CI image
  is not pinned by digest. Cross-cutting issues (multi-relay ordering, RLS, no latency chaos) keep it from going
  higher.
