# Gate audit, round 3: Gate 2 (SDE-2) and Gate 3 (SDE-3)

- **Auditor:** a subagent of the building session, not a fresh session. Independence caveat: engineering-gates.md asks
  for a fresh session (DECISIONS-PENDING 22). The owner should re-run this audit in a fresh session or accept it with a
  dated note.
- **Date:** 2026-12-16
- **Commit audited:** `de10ce594d7391973b092120f33c525f1411025f` (`de10ce5`, branch `main`, HEAD). Remediation commits
  checked: 8fdcc45, 91fc6d5, 18ed1a1, adc838f, de10ce5 (diff `0127f9b..HEAD`). Round 1: [audit-report.md](audit-report.md).
  Round 2: [round-2-audit-report.md](round-2-audit-report.md). Remediation list: [remediation.md](remediation.md),
  section "Remediation of round 2".
- **CI on that commit:** run 49743468124, checked read-only with `gh run view`: headSha de10ce5, conclusion success;
  the static, ml, integration, security, mutation and e2e jobs all succeeded.
- **Running stack:** the credx-* containers were healthy. The API and worker image was built at 07:11 UTC, after the
  last source change (`adc838f`; `de10ce5` changes only a Python test and a document). The md5 sums of `pdf-scan.js`,
  `db.js` and `outbox.js` inside `credx-api-1` match HEAD, so R2-F-06 is fixed.
- **Method:** I read every diff since `0127f9b` and the code around it, and re-ran the allowed gates and the three
  integration files that hold the new tests. I fuzzed cursors against the live stack. I timed and probed the HEAD
  `pdf-scan.js` module from scratch scripts outside the repository, and reproduced the stall with an upload to the live
  stack. I also probed `fairness.attribute_report` with degenerate inputs. Apart from this report, I changed no file in
  the repository. The scripts used synthetic organizations (`owner-<random>@example.com`), synthetic PANs and synthetic
  PDFs.

## Commands run by the auditor

| Command | Result |
|---|---|
| `npm run lint` | exit 0 |
| `npm run check:types` | `files=112 looseType=0 cast=0 suppression=0` |
| `npx vitest run --project unit` | 22 files, 160 tests passed |
| `npx vitest run --project integration` on `pagination`, `document-limits`, `outbox` | 21, 25 and 10 tests passed |
| `gh run view 49743468124` | headSha de10ce5, success, all 6 jobs success |
| Live cursor fuzz (7 list routes, 609 requests, paced under the 300/min user limit) | 82 × 200, 527 × 400, **0 × 5xx** |
| `scanPdf` timing and bypass probes (node, HEAD module) | See R3-F-01 and R3-F-02 |
| Adversarial upload to the live stack (67 KB) | 201 after 7.66 s; `/healthz`, sent during the upload, took 6.6 s |

## Round-2 findings: verification

| Finding | Sev | Status | Evidence |
|---|---|---|---|
| R2-F-01 cursor timestamps give 500 | S1 | **Fixed** | `db.js` `isIsoTimestamp` requires `^(\d{4})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$` (ASCII `\d`, no `u` flag), a year of at least 1970, and an exact round trip. Every value PostgreSQL could reject is refused before the query. Live fuzz on all 7 lists: years 0000, 1969, 10000, ±6-digit, Feb 29 in a non-leap year, month 13, hour 24, second 60, Arabic-Indic and full-width digits, trailing newline or NUL, leading or trailing space, lowercase `z`/`t`, `infinity`/`epoch`/`allballs`/`now`, non-string values, 4-digit fractions; ids in upper case, with a newline, braces or no hyphens; truncated and over-long arrays, a BOM, standard base64. Result: 0 × 5xx. Defence in depth: `middleware.js` `toAppError` maps SQLSTATE class 22 to 400 (see R3-F-04 for a side effect). The test adds 7 tamper cases on every list, plus a unit test of the classifier |
| R2-F-02 quadratic PDF scan | S1 | **Not fixed (R3-F-01, S1)** | The forward token pass is linear, and the three test inputs pass. But each stream's dictionary is the text from the object's first header to the `stream` keyword. `objStart` is reset only by `endobj`, so with no `endobj` every later stream's dictionary covers the whole prefix, and `classify` scans it with the NAME regex twice. That cost is O(streams × prefix) |
| R2-F-03 object-stream bypasses | S2 | **Fixed for the 9 reported cases**; new bypasses of the same class (R3-F-02, S2) | Every reported filter case, `/Fl`, filter chains, predictors, indirect `/Filter` and `/Type`, and the `(1 0 obj)` string is now refused or scanned (tested). `/RichMedia` and `/XFA` were added. `/AA` and `/OpenAction` were not added; see the note under R3-F-02 |
| R2-F-04 ordering with several relays | S2 | **Fixed** | See "Outbox advisory lock" below |
| R2-F-05 parking behind dead letters undocumented | S3 | Fixed | ADR-0020 "Ordering" paragraph; runbook step 4 |
| R2-F-06 local image not from HEAD | S3 | Fixed | The image source matches HEAD (md5 above) |
| R2-F-07 "96.20 %" | S3 | Fixed | README now says 96.52 %; `stryker-run-2026-12-15-97.01.txt:22` shows `contracts | 96.52` |
| R2-F-08 empty attributes file | S3 | Fixed as reported; residual of the same class (R3-F-03, S2) | `train.py:170` refuses `shape[1] == 0`; tested. But a non-empty file can still pass the gate vacuously |
| R2-F-09 parity fixture provenance | S3 | Fixed | `credx_ml/feature_golden.py` regenerates all 205 cases; the test compares them with the committed fixture (see the 1e-12 judgement below) |
| R2-F-10 Python image not pinned | S3 | Fixed | Pinned by digest in `ci.yml:124` and in the dependency register; CI pulled it successfully |
| R2-F-11 CLI imports the registry directly | S3 | Fixed | `scripts/models.js` imports from `scoring/index.js` only, which re-exports the five registry functions |

### Outbox advisory lock (R2-F-04)

- **Correctness.** `claim` now runs in its own transaction: first `pg_advisory_xact_lock(7262019001)`, then the
  UPDATE. Under READ COMMITTED, the UPDATE's snapshot is taken when the statement starts, which is after the lock is
  granted. A second relay therefore sees the first relay's committed leases, and its `NOT EXISTS` (earlier event of the
  same aggregate is leased) blocks the successors. This closes the round-2 interleaving.
- **Deadlock.** None found. The lock is the first thing taken in the transaction. While a claim holds it, the claim
  waits on no row lock (`FOR UPDATE OF o SKIP LOCKED`, and the subqueries only read). `markPublished`, `markFailed`,
  replay and the producers never take the advisory lock. So no cycle is possible. The lock is transaction-scoped, so a
  crashed relay releases it when its connection ends.
- **Test.** `outbox.test.js` "R2-F-04 …" holds relay A's lock and an uncommitted lease on e₁. It asserts that relay B
  is still waiting after 300 ms, and that after A commits, B publishes nothing for the aggregate. With the old claim, B
  would skip the locked e₁, read it as unleased, and publish e₂, so the test discriminates. The only timing assumption
  is that B is still blocked at 300 ms, and a blocked B cannot finish early, so the test cannot pass falsely.
- **Residual (known, not new).** If a publish runs past the 30 s lease, another relay can reclaim the row. This is
  accepted at-least-once behaviour (ADR-0020).

### The 1e-12 test change (de10ce5)

This is a legitimate correction, not a weakening. The byte-for-byte test was added one commit earlier (`adc838f`) in the
same remediation, and it turned CI red on Linux (run 49741479879, as cited) because of last-bit libm differences. The new
test still requires exactly 205 cases, the same `featureVersion`, the same key sets, and identical strings. Numbers must
match within rel/abs 1e-12, the tolerance the Node parity test already uses for the same fixture. No earlier gate was
loosened. The remediation table records the change.

## Findings (round 3)

Severity: S0 critical, S1 high (a gate criterion not met, or a correctness bug in a gated item), S2 medium, S3 low.

### Gate 2 (SDE-2)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| R3-F-01 | **S1** | 2.8 document limits; R2-F-02 not closed | `apps/api/src/modules/documents/pdf-scan.js:91-95` (`step`: `objStart` reset only by `endobj`; `dict = text.slice(objStart, at)`), `:66-73` (`classify` calls `keyValue`, which scans the whole dictionary for each absent key), called synchronously from `documents.service.js:63` | Input: `%PDF-1.7\n1 0 obj\n` + N names (`/a`) + M × `stream\nendstream\n`, with no `endobj`. Every stream's "dictionary" is the whole prefix, so the work is M × N. Measured with the HEAD module: 0.1 MB (50 000 names, 2 000 streams) took **45 s**; 0.2 MB took 56-57 s; with plain-letter filler, 1 MB + 2 000 streams took 2.0 s and 1.9 MB took 5.3 s. Live: one authenticated **67 KB** upload (25 000 names, 1 000 streams) took 7.66 s and was accepted (201). A `/healthz` sent during it waited **6.6 s**, so the event loop was blocked for every tenant. The caps allow 20 000 streams and 20 MB, which extrapolates to hours of CPU per upload, and the upload limit is 20 per minute per user. The remediation's timing test uses three uniform inputs that never grow a dictionary, so it misses this class. remediation.md calls the scan "linear", which is not true | End a dictionary at the first `stream` after its header, then set `objStart = -1` after each stream, so a dictionary is never re-read. Or cap the dictionary length (for example, 64 KB) and refuse when it is exceeded. Parse each dictionary once for all keys. Add a timing test with one header, a large name filler and many streams |
| R3-F-02 | S2 | 2.8 active content; R2-F-03 class still open | `pdf-scan.js:46-60` (`keyValue` takes the first textual occurrence of a key, including inside strings and nested dictionaries), `:20` (`TOKENS` matches `endobj` and `stream\n` inside strings, and needs EOL right after `stream`) | Each of these object streams holds a Flate-compressed `/Type /Page` and `/S /JavaScript /JS (…)` (the control case is detected as `["JS","JavaScript"]`, 1 page). Each returns `activeContent: []`, `pages: 0`, `refused: null`: (1) `<< /T (/Type /X) /Type /ObjStm … >>` (a string before the key); (2) `<< /Sub << /Type /X >> /Type /ObjStm … >>` (a nested dictionary); (3) `/T (endobj)` in the dictionary (resets `objStart`, so the dictionary is empty and the stream is skipped); (4) `/T (stream\n)` before `/Filter` (the stream opens early, is classed as `plain` and is never inflated); (5) `stream \n`, a space before the EOL, which pdf.js and PDFium are believed to tolerate; (6) a comment between the generation number and `obj`. Cases 1 to 4 are valid PDF syntax for any conforming parser; 5 and 6 depend on viewer leniency. In addition, classification rests on `/Type /ObjStm`, while a reader reaches an object stream through the xref stream. Whether pdf.js checks `/Type` was not verified in this run. `/OpenAction` and `/AA` (asked for in round 1) are still not flagged. The "fail closed" claim in remediation.md is therefore overstated | Tokenize strings, so `(…)` contents are skipped, and parse dictionaries with nesting. Refuse a dictionary in which a key occurs twice or `/Type` is not a top-level direct name. Accept only `stream` + optional spaces + EOL, and refuse any other `stream` token. Better: refuse every compressed stream referenced from an xref stream type-2 entry unless it decodes, or delegate to a real parser (qpdf or pdf.js) in the intelligence service |
| R3-F-04 | S3 | ADR-0021 error classification | `apps/api/src/http/middleware.js:109-110` | Every SQLSTATE class 22 error is now a 400 and is not logged. A server-side bug, such as a bad cast in a repository with server-built values, would surface as a client error with no log line. That is contrary to ADR-0021 ("every other error stays a 500, a bug signal") | Keep the 400, but log `{ code: err.code }` at warn level (no message, no PII), or count it in a metric |
| R3-F-05 | S3 | Docs consistency (G2-F-06) | `docs/architecture/multi-tenancy.md:32` | Still says "From SDE-2, row-level security … blocks reads and writes of other tenants' rows". Round 2 noted this, but it is neither fixed nor listed as open | Mark the layer "planned; not enabled (DECISIONS-PENDING 25)" |

### Gate 3 (SDE-3)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| R3-F-03 | S2 | 3.x fairness gate; R2-F-08 class (pre-existing code, not introduced by these commits) | `intelligence/credx_ml/fairness.py:67-75` (`names = sorted({str(v) …})`, then `groups == g`); `dataset.py:72` (left merge) | Groups are named by `str(v)` and then selected with `groups == g`. A numeric-coded attribute (`gender` = 0/1, which `pd.read_csv` reads as int64) therefore matches no row: every group has `count: 0`, AIR = 1.0, EOD = 0.0 and `withinLimits: true`. An attributes file whose `applicant_id`s do not match gives all-NaN values and passes the same way, as does a constant column. Reproduced with `attribute_report` on 1 000 synthetic rows. The shipped synthetic attributes are strings, so the delivered model is unaffected. The gate silently passes on the external-CSV path that G3-F-02 and R2-F-08 were meant to close | Cast the values with `astype(str)` before grouping. Refuse an attribute with fewer than 2 groups, any empty group, or more than a small share of missing values after the merge. Add tests for numeric codes, unmatched ids and a constant column |

### New S0 or S1 introduced by these commits

None. R3-F-01 is the round-2 S1 not closed (the new scan is a different implementation with the same super-linear
class), not a new regression. The advisory lock, cursor validation, data-exception mapping, CLI import change and image
pin introduce no S0 or S1.

### Hard rules on the changed files

| Rule | Result |
|---|---|
| No weakened tests or gates | Clean. No `.skip`, `.only`, `.todo`, suppression, `@ts-` or `noqa` was added, no threshold or floor changed, and no assertion was removed except the byte comparison replaced in `de10ce5` (judged legitimate above). The `unavailable.test.js` change only adds a case |
| No PII or tokens logged | Clean. The new 400 mapping logs nothing (see R3-F-04 for the observability side). No new log site prints a message, a body or a token. The auditor's scripts printed no token |
| Synthetic fixtures | Yes. Tests use example.com organizations, synthetic PANs, hand-built PDFs, the seeded synthetic training data and hand-made edge rows (`feature_golden.py`) |
| Expand-only migrations | No migration changed |

## Left-open items

- **G2-F-06 (row-level security)** is honestly recorded. DECISIONS-PENDING 25 states that RLS is not enabled, gives the
  options and the reason, and asks the owner to schedule it; the `db.js` header comment agrees, and remediation.md lists
  it under "Left open" and "Still open". The stale sentence in `multi-tenancy.md` is R3-F-05.
- **G2-F-10, G2-F-12, G3-F-06, G3-F-08, G3-F-09, G3-F-10** are listed in remediation.md "Left open (recorded, not
  fixed)", each with a reason. The reasons match the code: for example, G3-F-08 still logs the message in the API's
  unhandled path, as stated.
- **Not honest as written:** remediation.md describes R2-F-02 as fixed with a "linear" scan and R2-F-03 as "fail
  closed". Both are contradicted by R3-F-01 and R3-F-02.

## Verdicts

- **Gate 2 (SDE-2): FAIL.** 0 S0 and 1 S1 open:
  - R3-F-01: the PDF scan is still super-linear. One 67 KB upload blocked the live API for about 7 s, and the size
    caps allow hours.

  R2-F-01 (cursor) and R2-F-04 (multi-relay order) are fixed and verified.
- **Gate 3 (SDE-3): PASS.** 0 S0 and 0 S1 open. R3-F-03 (S2) should be fixed before any model is trained on
  external data.

Counts: S0 = 0, S1 = 1 (R3-F-01), S2 = 2 (R3-F-02, R3-F-03), S3 = 2 (R3-F-04, R3-F-05).

## Ratings (0-10, from the code, tests and evidence at de10ce5)

- **SDE-1: 9/10.** The foundation is still strong and enforced: declarative per-route access, strict input
  validation, the tenant context from the verified token, the orgId-first fitness test and the isolation suite. Lint and
  type-escape checks are clean. Nothing in this round weakened it.
- **SDE-2: 6/10.** The cursor fix is now thorough, with no 5xx under broad live fuzzing, and the advisory-lock claim is
  correct, deadlock-free and tested with a discriminating test. But the same denial of service in the upload path has
  survived two remediation rounds: the timing test covered only the examples, not the class, and the object-stream
  check still has syntax-level bypasses. RLS is still not enabled (recorded).
- **SDE-3: 7/10.** Parity, provenance (committed generator), the pinned image and the CLI layering are good, and the
  1e-12 change is a sound correction. The fairness gate, however, still passes vacuously on numeric-coded or unmatched
  attributes on the external-data path, which undercuts the "fairness is not optional" claim.
