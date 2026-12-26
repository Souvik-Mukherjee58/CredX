# Final report: SDE-3 hardening run (branch `sde3-hardening`, 2026-12-26)

The previous report is in git history at `daa1816`. Nothing was pushed, merged or deployed. All data was synthetic: local Docker stores and the `credx_test`, `credx` (local dev) and `credx_perf` databases. Decisions for the owner are in [DECISIONS-PENDING.md](DECISIONS-PENDING.md), items 28 to 43.

## Tasks

| # | Status | Commits | Tests (all fail without the change) | Measured |
|---|---|---|---|---|
| 1 PDF DoS | Done | f04b49c, 1e37638, 43ac11f, 14160d1, c140562 | unit `pdf-scan-hostile` (19 shapes at 1, 5 and 20 MB, refusals, encryption), `pdf-scan-pool`, `multipart`; integration `pdf-scan-isolation` (/healthz during 20 MB uploads, timeout, upload cap) | The old scan took 6.3 s for an 80 KB digit run (quadratic). Now every 20 MB shape grows linearly; the worst is 2.8 s at 20 MB before the long-name fix and 59 ms after |
| 2 Sessions | Done | 5d5531e, 43ac11f | integration `session-refresh` (parallel refresh, replay after the window, reissue cap, other client, logout racing refresh, 25 users behind one IP); web `refresh-lock`, `session-retry` | Before: the second tab's refresh revoked the family, and a logout racing a refresh left a live token |
| 3 RLS | Done | 6f7ea34, 211e2b9, 76df681 | security `rls` (coverage for every tenant table and role_permissions, role privileges, the exact list of definer functions, unfiltered read/update/delete/insert, no tenant, pooled connection) | 18 tables forced. 10 reviewed SECURITY DEFINER functions plus 2 retention functions |
| 4 Underwriting | Done | 003c018, e136b24, 30044f2 | integration `underwriting`, `underwriting-checker` (races, forbidden roles, self-approval, illegal transitions, If-Match, idempotency, rollback, DB constraints); contract `underwriting`; unit `underwriting-model`; web `underwriting`; e2e `underwriting-journey` | Maker and checker are kept apart by 4 CHECK constraints and the service |
| 5 Consumer | Done | 135eb54, 30044f2, 43ac11f | integration `submission-consumer` (12 cases: SIGKILL of a child process inside the transaction and between commit and XACK, duplicates, poison, capped retries, outage, lost group, DLQ replay, withdrawal race) | Exactly one case at both kill points |
| 6 Lifecycle | Done | 4f2bdfb | integration `data-lifecycle` (each job run twice at once) | Outbox purge batch 1.5 s → 1.4 ms with its index |
| 7 Fairness | Done | 95d461c, 5fbee23 | `test_fairness_inputs.py` (numeric, string, boolean, mixed forms, missing values, total discrimination, CLI exit 2) | mutmut kill rate 0.8994 (floor 0.89), in the CI image |
| 8 Performance | Partial | 9e4b859, 211e2b9, 14160d1 | integration `round-trips`, `observability` | See below. Throughput rose 19%, but one API process remains the ceiling |
| 9 Edges | Partial | 11b605a, a51df76 | web `edges` (paging on 6 lists, stale search, idempotency key on refresh and network retry) | Unused permissions are not removed (decision 42) |

**Performance.** Hardware: AMD Ryzen 7 8840HS (8 cores, 16 threads), 31.3 GB RAM. Docker Desktop VM with 16 vCPUs and 15.3 GB; k6 runs on the same machine. Method: k6 `MODE=capacity`, 40 s steady per step, 40 tenants, rate limits raised by a scratch compose override. One iteration is one list and one create. Before and after were run back to back on a quiet machine.

| Offered (it/s) | Before: completed / p95 list / p99 list / p95 create / p99 create / pool wait | After |
|---|---|---|
| 100 | 94.7 / 1324 / 1509 / 1365 / 1547 ms / 248 ms | 99.95 / 196 / 242 / 238 / 290 ms / 14.6 ms |
| 150 | 96.1 / 3575 / 3599 / 3618 / 3642 ms / 1112 ms | 114.7 / 3459 / 3536 / 3512 / 3593 ms / 829 ms |
| 200 | 94.8 / 3675 / 3706 / 3695 / 3746 ms / 1201 ms | 105.8 / 3702 / 3819 / 3791 / 3893 ms / 1052 ms |

- **Errors:** 0 in every step.
- **Audit-chain head:** 3–5 ms, and no lock waits were sampled on it at any load.
- **Diagnosis:** PostgreSQL backends were mostly idle in transaction while the API process used a full core. Connections were held across round trips that waited on the event loop.
- **Fix:** the per-request access check went from a 4-statement transaction to one call. A list request now costs 5 round trips (was 8) and a create 14 (was 17).
- **Result:** the plateau rose from about 96 to about 115 iterations/s (230 requests/s). The single Node thread is still the limit (decision 43).
- **Query plans** (200 tenants, 1M applications, 2M scores, 2M outbox rows):
  - `/metrics` drift for the served model: 296 → 13 ms.
  - Drift for the shadow model: 263 → 2 ms. This needed a `shadow_version` column, because under RLS `->>` cannot be an index condition.
  - Outbox purge batch: 1.5 s → 1.4 ms.
  - The queue, lists and tenant drift already used indexes.

**Reviews.** A separate reviewer agent ran 3 rounds.
- **Round 1:** 11 findings, 3 of them high (PDF NUL names, untyped object streams, checker override laundering). All high and medium findings are fixed.
- **Round 2:** 6 findings, no high. Fixed: consumer attempt counting, /Encrypt, refresh retry, upload cap. Accepted: decisions 40 and 41.
- **Round 3:** no high or critical. role_permissions RLS is fixed; the rest is by design (decisions 37 and 40).

## Checks (final state, 76df681)

| Check | Result |
|---|---|
| Lint, format | Passed |
| Typecheck | Passed |
| Architecture | Passed: size limits, cycles, module boundaries, dependency rules, no type escapes, duplication (3 clones, the same as the baseline) |
| OpenAPI, docs | Passed |
| Unit, web, integration (including security and resilience) | Coverage run: 603 tests passed, thresholds met (lines 97.8%, branches 90.6%) |
| Browser (Playwright on the compose stack) | 5 of 5 passed |
| Python | ruff, mypy and pytest (84 tests) passed; mutmut 0.8994 |
| Stryker | 96.67% (break threshold 95%; baseline 97.48% on a smaller set, now including underwriting.model.js) |
| npm audit (high) | Passed (5 moderate issues; the baseline count was not recorded) |
| gitleaks | No leaks |

**Not run:**
- **CI on GitHub:** not run, because nothing was pushed.
- **mutmut:** run in the pinned CI Docker image, because it cannot run on Windows.
- **k6 strict mode:** not run. The capacity runs used raised rate limits.

## Open defects and owner decisions

- **Open defects:** no known critical or high defect.
- **Known limits:**
  - One API process caps throughput at about 230 requests/s on this machine.
  - The API and the worker share one database role, so the API role can call the relay and retention functions (decision 37).
  - 13 catalogue permissions are unused (decision 42).
  - There is no policy module, so there are no maker-checker thresholds, authority limits, queue priority or sanction offers (decision 34).
- **Decisions for the owner:** items 28 to 43 in DECISIONS-PENDING.md. These include two test changes the task required: the reuse test now replays from another client (30), and a checker return now blocks a solo approval (39).
