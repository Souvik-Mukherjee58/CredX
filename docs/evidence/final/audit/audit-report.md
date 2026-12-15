# Gate audit: Gate 2 (SDE-2) and Gate 3 (SDE-3)

- **Auditor:** a subagent of the building session, not a fresh session. Independence caveat: engineering-gates.md asks
  for a fresh session. See DECISIONS-PENDING item 22. The owner should re-run this audit in a fresh session or accept
  it with a dated note.
- **Date:** 2026-12-16
- **Commit audited:** `19f966bb3ff282c866475a77e70a7dd66169baa7` (`19f966b`, branch `main`, HEAD)
- **CI on that commit:** run 49628890482. The auditor checked it read-only with `gh run view`: conclusion success;
  jobs static, integration, e2e (smoke and strict load), mutation, ml and security all succeeded.
- **Method:** I read the code, tests, configuration and evidence. I re-ran some read-only commands (listed below).
  Each finding was checked against the code. Two findings were also reproduced against the running local stack.
  Stryker, mutmut and the integration suite were not re-run, as instructed; for those I relied on the saved evidence
  and on CI.

## Commands run by the auditor

| Command | Result |
|---|---|
| `npx vitest run --project unit` | 22 files, 155 tests passed |
| `npm run lint` | exit 134 (V8 heap out of memory) at the default heap on this machine; `NODE_OPTIONS=--max-old-space-size=4096 npx eslint . --max-warnings 0` exit 0 |
| `npx tsc -p tsconfig.json` | exit 0 |
| `npm run check:types` | `files=112 looseType=0 cast=0 suppression=0` |
| `git grep` for `.skip/.only/.todo/xit/xdescribe/eslint-disable/@ts-ignore/@ts-expect-error/istanbul ignore/v8 ignore/noqa/type: ignore/pytest.mark.skip/skipIf` | Hits only in the type-escape checker and its own test (which list the patterns they ban) |
| `git log -p` on `stryker.config.mjs`, `intelligence/tools/mutation_floor.py`, `load-tests/thresholds.json`, `vitest.config.js` | Thresholds were only ever raised or tightened. Stryker break 95 since it was added. mutmut floor 0.89. Load limits went from 100000 ms placeholders to 30/50/600 ms. Coverage went from 90 to 95 lines plus 90 branches |
| `gh run view 49628890482` | headSha 19f966b, success, all 6 jobs success |
| `node scripts/ml/card-tables.js docs/evidence/phase-3/ml/v1.1.0/metrics.json` | All 39 generated lines appear verbatim in `docs/model-cards/0001-credx-pd-scorecard.md` |
| `sha256sum apps/api/models/credx-pd-scorecard/*.json` | Matches `registry.json`, the model card and `reproducibility.txt` |
| k6 numbers in `docs/evidence/phase-2/load/README.md` and `load-tests/thresholds.json` | Each value found in `ci-run-49607536713.txt` or in `baseline-run-{1,2,3}{.txt,-summary.json}` |
| Probe against the local compose stack: `GET /api/v1/loan-applications?cursor=<crafted>` with a synthetic organization | **500** for three crafted cursors (see G2-F-01). The API log shows `invalid input syntax for type uuid: "x"`, `... timestamp with time zone: "1"`, `date/time field value out of range: "2026-02-30"` |

## Findings

Severity: S0 critical, S1 high (a gate criterion not met, or a correctness bug in a gated item), S2 medium, S3 low.

### Gate 2 (SDE-2)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| G2-F-01 | **S1** | 2.7 cursor pagination (tamper) | `apps/api/src/platform/db.js:66-77` (`decodeCursor`), `paginate` at :93-98; `apps/api/src/http/middleware.js:118-121` | `decodeCursor` checks the cursor with `Date.parse(createdAt)` and `typeof id === 'string'`. V8 accepts strings that PostgreSQL rejects (`"1"`, `"2026-02-30"`), and any string passes as the id. PostgreSQL then raises 22P02/22007/22008. The error handler does not map these, so the API answers **500 INTERNAL_ERROR** instead of 400. I reproduced this on `/loan-applications` with three crafted cursors. The same `paginate` serves all 7 cursor lists. `tests/integration/pagination.test.js` claims "every list rejects a tampered cursor with 400", but it only tries an id of type number and a non-date string. The 500 path also logs the raw PostgreSQL message and stack, including the SQL and the client-supplied value (see G3-F-08) | Validate strictly in `decodeCursor`: `createdAt` must match the ISO format `encodeCursor` writes (`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/`) and round-trip through `new Date(x).toISOString() === x`; `id` must be a UUID. Add these three cases to the tamper `it.each` |
| G2-F-02 | **S1** | 2.3 transactional outbox | `apps/api/src/platform/outbox.js:73-87` (`claim`), :139-160 (`publishBatch`), :198-222 (`replayDeadLetters`); design in `docs/architecture/10-event-architecture.md:152-156`; ADR-0020 says "ordering ... are final" | Per-aggregate order holds only within one claimed batch. When event 1 of an aggregate fails, it gets `next_attempt_at` in the future, and the later events' leases are released. On the next tick (1 s later) `claim()` selects every due, unleased row, so **event 2 of the same aggregate is published while event 1 waits in backoff**. The test at `outbox.test.js:212-233` asserts exactly the state that leads there: the `withdrawn` row has 0 attempts and no lease, and `submitted` is in backoff. After 8 failures event 1 is dead-lettered, and every later event flows. A replay then re-inserts event 1 after its successors were published. The worker also allows several relays (`worker.js:2`), but doc 10 requires a single relay under `lock:outbox-relay` to keep order. I could not run an executable probe because the local stack was stopped during the audit; this finding rests on the code and on the test's own asserted state | In `claim()`, exclude rows whose aggregate has an earlier unpublished row: `AND NOT EXISTS (SELECT 1 FROM outbox_events e2 WHERE e2.aggregate_id = outbox_events.aggregate_id AND e2.published_at IS NULL AND (e2.created_at, e2.id) < (outbox_events.created_at, outbox_events.id))`. Decide and document (ADR-0020) what happens to successors of a dead-lettered event: park them, or dead-letter the aggregate. Add a two-tick test |
| G2-F-03 | S2 | 2.5 audit hash chain | `apps/api/src/modules/audit/audit.service.js:81-83`, `audit.repository.js:34`, `apps/api/scripts/verify-audit.js:13-16` | `verifyChain` walks the events but never compares the last event with `audit_chain_heads.last_seq` and `last_hash`. Deleting the newest N events (tail truncation), or all events, therefore verifies as valid. `verify-audit.js` iterates only `organizations`, so the platform chain (`chain_key = 'platform'`) is never verified | Load the head in `verifyChain` and require `checked == last_seq` and `last event hash == last_hash`. Verify the platform chain in the command. Add a tail-deletion test |
| G2-F-04 | S2 | 2.8 document limits (active content, pages) | `apps/api/src/modules/documents/pdf-scan.js:1-6,18-31`; `docs/architecture/11-security-architecture.md:101` | The byte scan cannot see names inside compressed object streams (`/ObjStm`). A PDF that keeps `/JavaScript` or its page objects in an object stream passes both the active-content check and the 200-page limit. The documented mitigation ("SDE-2 parsing in the intelligence service") does not exist in the repository | Refuse PDFs that contain `/ObjStm` (or `/XRefStm` plus object streams) until the parser exists, or inflate FlateDecode streams with `node:zlib` and scan them. Also add `/AA`, `/OpenAction` with `/Launch`, `/RichMedia` and `/XFA` to the list |
| G2-F-05 | S2 | Hard rule "no invented numbers" | `docs/evidence/phase-2/mutation/README.md:13,17,21` | Three numbers trace to no saved output, in the tree or in git history: "70.50 %" (first run), "94.72 %" (first run with scoring files) and "contracts are 96.20 % or more per package" (the saved runs show 96.52 % and 96.58 %). The 97.01 % run is traceable only through git history (`git show ae3974d:docs/evidence/phase-2/mutation/stryker-run.txt`), and `stryker.config.mjs:32` still cites it | Save the outputs, or delete the numbers. Correct "96.20" to a saved value. Point the config comment at the current saved run (97.29 % local, 97.43 % CI 49628890482) |
| G2-F-06 | S2 | Tenant isolation (defence in depth) | `apps/api/src/platform/db.js:1-2,31`; all migrations; `docs/architecture/multi-tenancy.md:32,74` | The design makes row-level security an SDE-2 control ("From SDE-2, row-level security with SET LOCAL app.org_id"), and an RLS test is listed for SDE-2. No migration enables RLS or creates a policy, yet the `db.js` header says `app.org_id` is set "for row-level security (SDE-2)". Application-level isolation is tested and holds; the second layer is missing | Add `ENABLE/FORCE ROW LEVEL SECURITY` and policies on tenant tables in an expand-only migration, with the reviewed exceptions (relay, drift gauge, rotation). Alternatively, record a dated deferral in DECISIONS-PENDING and correct the comment |
| G2-F-07 | S3 | 2.1 idempotency | `apps/api/src/http/idempotency.js:48-50` | On `close` the lock is deleted without checking its owner. A request that outlives the 30 s TTL can delete the lock of a newer request with the same key. Duplicates are still stopped by `recordResponse` (`ON CONFLICT ... WHERE expired`), so the impact is a 409 CONFLICT where a clean "in progress" 409 would be expected | Delete only if the value equals `reqId()` (a Lua compare-and-delete) |
| G2-F-08 | S3 | 2.6 rate limits | `apps/api/src/http/rate-limit.js:18-21` | `INCR` and `EXPIRE` are separate calls. If `EXPIRE` times out after `INCR` returned 1, the key never expires. Limiting stays correct because the key includes the window, but keys leak | `SET key 0 EX ttl NX` then `INCR`, or one `MULTI` |
| G2-F-09 | S3 | 2.12 observability | `apps/api/src/app.js:50-54`; `infra/compose/docker-compose.yml:52` | `/metrics` needs no authentication on the API port. The comment says it is not public because nginx proxies only `/api/`, but compose publishes `3000:3000` on all host interfaces (verified: `curl localhost:3000/metrics` returned 200). Each scrape also runs the cross-tenant drift queries | Bind the API port to `127.0.0.1` in compose (or do not publish it), or serve `/metrics` on a separate internal port. Cache the drift gauge |
| G2-F-10 | S3 | 2.13 OpenAPI | `scripts/openapi/generate.js:1-3` | Only the 19 JSON request bodies are generated from Zod. Responses, parameters and queries are hand-written and checked by the contract tests. This meets the item, narrowly | Generate response and query components from shared Zod schemas as they are added |
| G2-F-11 | S3 | 2.10 / 2.11 CI gates | `.github/workflows/ci.yml:8-10` | `cancel-in-progress: true` applies to `main`. Every commit goes straight to `main` (DECISIONS-PENDING 4), so a quick second push cancels the first commit's mutation and strict load jobs, and that commit never gets those gates | Use `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}` |
| G2-F-12 | S3 | 2.11 load | `load-tests/thresholds.json`; `docs/operations/capacity.md` | The limits are about 3 times the worst measured value. CI p95 is 6.48 ms against a 30 ms limit, so a regression of several times would still pass. The NFR-PERF-01 target of 50 requests/s is unmeasured. Both points are honestly documented | Tighten the limits after a few more CI runs. Measure 50 requests/s with seeded users |
| G2-F-13 | S3 | Reproducibility of gates | `npm run lint` | At the default Node heap, ESLint aborts with exit 134 on this machine. It passes with a 4 GB heap. CI passes | Set `NODE_OPTIONS=--max-old-space-size=4096` in the lint script, or narrow the type-aware lint scope |

Items with no finding: 2.2 (`FOR UPDATE` plus version check on every mutable resource, and race tests); 2.4
(fast-check reference-model, random-walk and allowed-action properties); 2.6 (fail closed for auth, fail open with a
warning for other routes, idempotent requests fail closed, tested in `resilience/redis-down.test.js`); 2.9 (26
fast-check properties in `packages/contracts/tests/properties.test.js`); 2.10 (contracts 96.58 %, permissions
98.44 %, total 97.43 % in CI 49628890482; break 95, never lowered); 2.11 (smoke on every push, strict with warm-up on
main, CI strict pass on HEAD); 2.12 (RED by route pattern, request ids, `/healthz`, `/readyz`, graceful shutdown for
the API and the worker).

### Gate 3 (SDE-3)

| Id | Sev | Item | Where | What is wrong | Fix |
|---|---|---|---|---|---|
| G3-F-01 | S2 | 3.1 serving parity | `apps/api/tests/unit/scoring/scorer.test.js:26-39`; `apps/api/src/modules/scoring/records.js:45-57`; `registry.js:46-55`; `scorer.js:52-55` | The 1e-9 golden test feeds the Python-built feature values to the Node scorer, so it proves only the scoring arithmetic. Node's feature builder (`featuresOf`: DTI from the contract EMI at the product's maximum rate, `logMajorUnits`, clipping) is never compared with Python `features.build`. The model's `featureVersion` is not checked against the Node builder at load. A missing or NaN numeric input silently falls into the last bin | Add golden cases from raw application fields through both builders. Refuse a model whose `featureVersion` differs from the Node builder's version (`ModelIntegrityError`). Reject non-finite inputs |
| G3-F-02 | S2 | 3.1 fairness gate | `intelligence/credx_ml/train.py:126-128,194`; `dataset.py:63-66` | When training on a CSV without `--protected`, `fair` is `None`, the gate is skipped and the exit code is 0. A real-data model can pass without any fairness evaluation. The synthetic path always evaluates | Fail (exit 2) when no protected attributes are given, unless an explicit, recorded `--no-fairness-reason` is passed |
| G3-F-03 | S2 | 3.5 runbooks | `apps/api/scripts/rotate-master-key.js:1`, `key-rotation.service.js:1`, `config/index.js:25`, `platform/crypto.js:52` cite a "key rotation runbook, docs/operations/runbooks.md" | `runbooks.md` has no key-rotation section (its sections are 5xx, outbox, audit, model integrity, drift). The shipped command for the most dangerous operation has no runbook | Add the runbook: preconditions, dry run, execute, verify, remove the old key, and rollback |
| G3-F-04 | S2 | Hard rule "new dependencies only per dependency-register.md" | `docs/architecture/dependency-register.md` (no rows); `intelligence/requirements-dev.txt`; `.github/workflows/ci.yml` (`python:3.13.1-slim-bookworm`) | ruff 0.17.6, mypy 2.4.1 and mutmut 3.9.0 are pinned and used in CI, but the register has no row for them; only ADR-0016 line 30 names them. prom-client and k6 did get register rows. The CI Python image is in neither the register nor the pinned image list, and it is not pinned by digest | Add register rows (version, licence, ADR-0016) for ruff, mypy and mutmut, and for numpy, pandas and scikit-learn with their versions. Add the Python image, pinned by digest |
| G3-F-05 | S2 | Hard rule "no invented numbers" | `docs/evidence/phase-3/ml/README.md:11` | The "before `test_exact_values.py`" row (668 / 152 / 10 / 830 / 80.48 %) has no saved output | Save that run's stats, or remove the row |
| G3-F-06 | S3 | 3.1 mutmut scope | `intelligence/pyproject.toml` `[tool.mutmut]` | Only `features.py`, `woe.py`, `metrics.py` and `fairness.py` are mutated. `scorecard.py`, `export.py` and `reasons.py` build the artifact that the API serves, and they are outside the 0.89 floor | Add them, and keep the floor from a fresh measurement |
| G3-F-07 | S3 | 3.1 rollback tooling | `apps/api/scripts/models.js:14,40-41` | `run()` writes the registry, then calls `loadRegistry` to "report the change as failed". If the load fails, the bad registry stays on disk, and the next API start serves no model. The script also imports `src/modules/scoring/registry.js` directly, which bypasses the module's `index.js` | Load and verify the candidate registry (all files' SHA-256) before `writeRegistry`. Export the registry functions from `scoring/index.js` |
| G3-F-08 | S3 | 3.3 log redaction | `apps/api/src/http/middleware.js:120`; `apps/api/tests/unit/log-sites.test.js` (`ALLOWED.err`) | The allow-list says `err` is "name and message only", but the unhandled-error site also logs `stack`. For PostgreSQL errors, message and stack carry the SQL and the client-supplied value (seen in G2-F-01). Zod validation keeps PII out of most queries, so this is low risk | Log `name`, `code` and a fixed message for driver errors. Drop `stack` in production, or make the log-site test enforce the allow-list's own description |
| G3-F-09 | S3 | 3.5 docs hygiene | `docs/adr/` (no ADR-0017); `docs/autopilot/DECISIONS-PENDING.md` (rows 18 and 19 absent, 22 before 20); `scripts/ml/card-tables.js` | The ADR numbering has a gap, and the decision rows are out of order. No CI step checks that the model-card tables still match `metrics.json` (they match today) | Add a placeholder "ADR-0017 (withdrawn)" or renumber. Order the rows. Run `card-tables.js` in a check mode in CI |
| G3-F-10 | S3 | 3.2 chaos | `apps/api/tests/resilience/*.test.js` | The chaos tests cut TCP connections (PostgreSQL, Redis, MongoDB) and check 503, Retry-After and recovery. Nothing injects latency or slow responses, and nothing runs the worker or relay through a Redis outage end to end | Add a latency proxy mode (for example, delay above the 250 ms Redis timeout) and a relay-under-Redis-outage test |
| G3-F-11 | S3 | 3.1 model selection | `docs/model-cards/0001-credx-pd-scorecard.md:79-82` | The remediation from 1.0.0 to 1.1.0 (dropping `history_months`) was chosen from out-of-time fairness results. The out-of-time window therefore influenced model selection, which slightly weakens it as an untouched holdout | State it in the card's limitations, or choose remediation on the validation window |

Items with no finding beyond those above: 3.1 synthetic data, WoE scorecard and gradient-boosting challenger,
out-of-time and 4-fold walk-forward validation, AUC, KS, Brier, calibration and ECE with bootstrap CIs, cost-based
threshold, PSI, reason codes, fairness gate (1.0.0 correctly REJECTED with age_band AIR 0.7178; 1.1.0 within limits),
SHA-256 registry with refuse-on-mismatch, shadow, rollback, drift endpoint and gauge, model card generated from
metrics, mutmut floor 0.89 against a measured 0.8916 in CI on main, byte-identical retrain. 3.3 isolation matrix
(covers every `tenantScoped` route with an id, including scores), scoring isolation test, rotation dry run by default,
cross-tenant blind-index test, log-site allow-list. 3.4 repositories-only SQL, orgId-first, expand-only migration
fitness tests with self-checks. 3.5 SLO queries over exposed metrics, a capacity note that cites only measured
numbers, a failure-mode matrix, and ADRs 0018 to 0021 for the phase's decisions.

### Hard rules: summary

| Rule | Result |
|---|---|
| No invented numbers | k6, mutation (current), ML metrics, fairness, SHA-256 and coverage numbers are traceable. Exceptions: G2-F-05 and G3-F-05 (historical "before" numbers with no saved output). I found no fabricated value |
| No weakened tests or gates | Clean: no skip, only, todo or suppression markers; thresholds only raised (git history checked) |
| Tenant isolation | `orgId` comes from the verified token (`router.js` `tenantContext`). Every new resource has an isolation test (idempotency keys, outbox replay, scores, drift, audit verify). RLS is missing (G2-F-06) |
| No secrets or PII logged | Log-site allow-list and runtime check exist. The k6 token incident was fixed forward (DECISIONS-PENDING 23). Residual: G3-F-08 |
| Synthetic labelled fixtures | Yes (SYNTHETIC labels in the model, data, k6 PAN with an invalid holder letter) |
| Dependencies per the register | G3-F-04 |
| Expand-only migrations | Yes (the new migration only creates; a fitness test enforces it) |
| Modules expose only `index.js` | `src/` is clean (depcruise). One script bypass (G3-F-07) |
| Money maths in `packages/contracts` | Yes (scoring uses `emi`, `dti` and `logMajorUnits` from contracts) |

## Verdicts

- **Gate 2 (SDE-2): FAIL.** 0 S0 and 2 S1: G2-F-01 (a tampered cursor gives 500) and G2-F-02 (outbox per-aggregate
  ordering is broken across retries). Both are small, local fixes. Re-audit those two items after the fix.
- **Gate 3 (SDE-3): PASS by the stated rule** (0 S0, 0 S1 in Gate 3 items). Gate 3 has 5 S2 findings. The rating
  below (7.5) is just under the 8/10 target, mainly because of the cross-cutting S1 in the outbox (per-aggregate
  ordering is an SDE-3 test row in doc 10), the missing RLS layer, and the gaps in documentation and parity. The
  owner should treat this as PASS with a shortfall against the rating target.

Counts: S0 = 0; S1 = 2 (both in Gate 2); S2 = 4 in Gate 2 and 5 in Gate 3 (9 in total); S3 = 7 in Gate 2 and 6 in
Gate 3 (13 in total).

## Ratings (0-10, from the code, tests and evidence only)

- **SDE-1: 9/10.** The foundation is solid and consistently enforced: a declarative route table where every route
  states its access, strict Zod input on every route, composite tenant keys, field encryption with blind indexes, an
  error envelope, a broad security, contract and journey suite (411 tests, 97.55 % lines), Playwright with axe, and a
  static gate stack in CI (ESLint, `tsc` checkJs strict, madge, dependency-cruiser, jscpd, a type-escape ratchet at
  0). The one point withheld is for local reproducibility of the gates (ESLint runs out of memory at the default heap)
  and a few documentation-hygiene items.
- **SDE-2: 7.5/10.** All thirteen items are implemented, with real tests, and most are evidenced in CI. Idempotency
  is done in the business transaction. Concurrency uses row locks plus versions. The audit chain has a verifier.
  Rate limits fail open or closed by route class. Mutation scores are 97 % with an honest list of equivalent mutants.
  k6 thresholds come from measurement. Prometheus RED metrics and graceful shutdown are in place. Two correctness
  defects in gated items stop it from passing: a crafted cursor gives 500 although the suite claims 400, and the
  outbox loses per-aggregate order across retries despite its design and ADR. The audit verifier also misses tail
  truncation, the PDF scan has a known bypass, and the RLS layer that the design assigns to SDE-2 is absent.
- **SDE-3: 7.5/10.** The classic-ML work is the strongest part. Python and Node are shown equal to 1e-9. The model
  retrains reproducibly to the same bytes. Real out-of-time and walk-forward validation, a cost-based threshold, and
  a fairness gate that actually rejected 1.0.0 lead to a remediated 1.1.0 kept in shadow for human approval. The
  registry has SHA-256 refusal and rollback, and drift is reported per tenant and platform-wide. Chaos tests cover
  the three stores, security depth is real (rotation with dry run, cross-tenant blind-index test, log-site
  allow-list), fitness tests have self-checks, and SLOs are written as queries over real metrics. It falls short of
  8 because: per-aggregate event ordering (an SDE-3 test row in doc 10) is broken; feature-builder parity between
  Node and Python and a feature-version guard are missing; the fairness gate can be skipped on the CSV path; the
  key-rotation runbook that the code cites does not exist; the dependency register lacks the Python toolchain; the
  chaos tests cover only connection cuts; and the 50 requests/s capacity target is unmeasured.
