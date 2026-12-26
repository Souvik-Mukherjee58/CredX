# Final report: "Finish CredX" run (branch `sde3-hardening`, 2026-12-26)

The previous run's report is in git history at `4d2a71d`. Nothing was merged, deployed or pushed to `main`; all data was synthetic. Decisions for the owner: [DECISIONS-PENDING.md](DECISIONS-PENDING.md) items 44 to 62.

## Tasks

| # | Status | Commits | Tests | Measured or proved |
|---|---|---|---|---|
| 1 Stuck cases | Done | ad458f1 | `underwriting-assign` (16), contract, unit, web | Assign, release on deactivation or role change, five race pairs; one lock order (members, application, case, audit head) |
| 2 Stale score | Done | df1a112 | `underwriting-score` (6) | 422 for every open case status; the case shows `score_id`, never a newer row |
| 3 Approval limit | Done | 4ddb517 | `underwriting-limit` (13), unit, web | Below, equal and above the limit; the limit raised and lowered after queueing; SQL bypasses refused (more in the reviews) |
| 4 Conditional approvals | Done | e4e432e | `underwriting-conditions` (7), contract, web | `conditions-met` with history, audit and outbox event; above the limit no participant confirms alone; a checker may approve with conditions |
| 5 Migrations | Done | 1313662 | `migrations` (5), `migrate-args` | `rollback` undoes one batch; `rollback-all` needs `--yes` and refuses under production; main's schema with rows upgrades, and the app serves the old rows |
| 6 Reliable tests | Done | f776956 | 14 files reworked | Unit and integration 5 runs × 575 tests passed; browser 3 runs × 5 passed |
| 7 Worker role | Done | 54b0d34, e50c0c9 | `database-roles` (18) | Each role refused the other's functions when it calls them; worker refused PII, decisions and status writes |
| 8 Several processes | Done | b1483b0 | `multiprocess/cluster` (7) | Kill under load: 33 to 35 writes acknowledged, none lost, one case each, chain valid (3 runs). 136, 198 and 208 it/s with 1, 2 and 3 APIs, 0 errors |
| 9 PDF memory limit | Done | 6c2d5ec, 98cc114 | `pdf-scan-limits` (13) | With the flag, a scan worker's 64 MB heap became 280 to 324 MB; the API now refuses to start |
| 10 Tracing | Done | ba2ff28 | `tracing` (4) | One request id on the outbox row, the stream entry, consumer logs and audit; 6 new metrics, no PII |
| 11 Failure recovery | Done | 32542b7 | `underwriting-outages` (6) | PostgreSQL, Redis and MongoDB cut and restored: no partial decision, no attempts spent; no defect found |

**Task 8, next bottleneck:**
- Every API process waited 0.41 s on average for one of its 10 pooled connections.
- There were no lock waits, the audit head took 6.7 ms, and event-loop lag p99 was 21 ms.
- Statement round trips slowed from 5.3 to 7.3 ms as connections grew from 20 to 30.
- **Diagnosis:** connections held across each request's statements, not CPU or locks (capacity.md; decision 57).

**Reviews:** three rounds by a separate reviewer agent, all fixed or recorded.
- **Round 1 (3f63bd3):** 4 high, 3 medium. Two deadlocks, a case reset to NEW, the sweep deleting files after a failed lookup, owner credentials in containers.
- **Round 2 (dd1d8c5):** 1 high, 3 medium. Approval written straight to the application row, a case reopened through CLOSED, two deadlocks.
- **Round 3 (3fbf541):** 1 high, 2 medium. The approval check walked around via DRAFT, an INSERT or a re-pointed case; the borrower not fixed; owner-deactivation deadlocks.
- One round-1 race test (claim against withdraw) passed before its fix too.

## Tests whose expected result changed

- **State machine:** the reference model gains `PENDING_APPROVAL checker_approve_with_conditions CONDITIONALLY_APPROVED` (19 to 20 transitions), and `REASON_REQUIRED` gains `conditions_met` (task 4).
- **rls test:** the API role's function list loses the three worker functions (task 7) and gains `credx_oldest_unclaimed_case` (task 10).
- **Schema parity:** the product input gains `makerApprovalLimit` (task 3).
- **Round-1 test:** it accepts the transition rule's message for the same refusal (round 3).
- **Wait limits:** the e2e assertion wait went from 5 to 20 s; Mongo and Postgres recovery retry until the test timeout; the audit verify-all test timeout went from 30 to 300 s, because it walks every tenant of the shared test database.

## Checks (final code, 3fbf541)

- **Static checks:** lint, format, typecheck, arch, types, cycles, deps, dup (3 clones, baseline), docs and openapi all pass.
- **Coverage run:** 754 tests passed; lines 97.96 %, branches 90.61 %.
- **Browser and load:** Playwright 5/5. `load:smoke` passed. `load:strict` passed: list p95 7.55 ms, create p95 17.86 ms, login p95 195 ms, 0 errors, 0 dropped.
- **Mutation:** Stryker 95.14 % (break 95). Python: ruff, mypy and pytest (84) pass; mutmut 0.8994 (floor 0.89) in the CI image.
- **Security:** `npm audit` high passes (5 moderate); gitleaks found no leaks.
- **GitHub CI:** run 51986987297 on 17c2185 is green (static, integration, e2e, security, ml). The first push failed in the integration job: compose required `WORKER_DATABASE_URL` while starting only the stores. That is fixed in 17c2185. CI's mutation job runs on `main` only, so it was skipped; Stryker and mutmut ran locally (above).

**Not run:**
- **Capacity on separate hosts:** all three APIs, k6 and PostgreSQL shared one machine.
- **mutmut on Windows:** it ran in the CI image instead.
- **CI's main-only steps:** `load:strict` and the mutation job, which run only on pushes to `main`; both passed locally.

## Open defects and decisions

- **Open defects:** no known critical or high.
- **Known limits:** the database checks the shape of the decision history, not who sent the SQL (decision 60). Cases queued before the limit existed carry none (59). Capacity flattens past two API processes (57).
- **Decisions for you:** items 44 to 62, notably the scoring block on NEW cases (48), checker conditional approvals (51), who may not confirm conditions (52), the worker role rollout (54 to 56) and the pool and transaction shape (57).
