# Final report: "last-gaps" run (branch `last-gaps`, 2026-12-27 and 2026-12-28)

Tasks 1 to 5 and 7 are done. **Task 6 did not reach its goal.** It asked for two review rounds in a row that find nothing of medium severity or higher. All ten rounds were used and none was clean. The tenth found one medium and two low problems. They are fixed and tested, but no fresh reviewer has looked at the code since.

Nothing was merged, deployed or pushed to `main`. Pull request #5 is still a draft. All data was synthetic. Choices made without the owner are LG-1 to LG-19 in [DECISIONS-PENDING.md](DECISIONS-PENDING.md). The notes made along the way are in [PROGRESS.md](PROGRESS.md); the previous run's report is in git history at `f77f7a3`.

## Tasks

| Task | Status | Commits | Main tests | Measured or proved |
|---|---|---|---|---|
| 1 Ended sessions stop at once | Done | d91aac4 | `session-end`, `session-start`, `round-trips` | Every way a session can end gives 401 on its next request; no extra statement per request |
| 2 Forgotten password | Done | d91aac4 | `password-reset` (API and web) | Single use, 30 minutes, races; the runbook's commands were run |
| 3 Invitations and dates of birth | Done | 6d18cb7 | `invitation-rights`, `birth-date` | Race with an acceptance; old rows stay editable |
| 4 PDF check that fails closed | Done | 0f8e735, 8e766a5 | `pdf-scan-mutations`, `-producers`, `-linearized`, `-hostile` | 175 of 175 files made from real producers accepted; 8 of 8 hostile linearized files refused |
| 5 Scaling limit | Done | e7df5d1 | `round-trips`, `tenant-transaction` | Below |
| 6 Independent review | Ten rounds done, **goal not reached** | Below | Every fix has a test that failed first | Below |
| 7 Final checks | Done | 4256c84, 09a4c7d, c3d32cf | Below | Below |

### Task 5: before and after

The limit is the CPU of each API process, not PostgreSQL or the audit chain. 44 % of that CPU went to the database client, so requests now send fewer statements (create an application: 13 before, 10 after; list: 5 and 4).

| API processes, 500 iterations/s offered | Completed before (3 runs) | After (3 runs) | Mean |
|---|---|---|---|
| 1 | 96.3, 126.2, 125.3 | 137.1, 145.4, 142.0 | 116 → 142 |
| 2 | 295.8, 222.2, 212.6 | 345.8, 330.8, 321.4 | 244 → 333 |
| 3 | 391.8, 390.4, 389.4 | 432.1, 457.6, 415.5 | 391 → 435 |
| 4 | 444.2, 457.6, 433.6 | 488.0, 482.4, 488.4 | 445 → 486 |

Against the best a single process does (158 iterations/s), two processes give 2.10 times and three 2.75 times (aims: 1.7 and 2.2), without an error. The mean p95 fell at every process count at this load. With three processes it fell only a little (list 1,008 to 960 ms, create 1,061 to 1,005 ms), and single runs before and after overlap. Every run is in the [capacity note](../operations/capacity.md).

## Task 6: the review rounds

Each round had a fresh reviewer who saw the source only. Every finding came with a failing test or exact steps.

| Round | Reviewed | High | Medium | Low | Fixed in | Most serious finding |
|---|---|---|---|---|---|---|
| 1 | 8193d86 and Task 5 | 2 | 1 | 4 | 9c6a1c2 | A draft could be submitted for a product that does not accept its borrower |
| 2 | 9c6a1c2 | 0 | 2 | 4 | 0f62149 | A checker could not enter the justification that some approvals need |
| 3 | 0f62149 | 1 | 0 | 6, and 1 suspicion that was confirmed | 9df4843 | Anybody could break a tenant's audit chain with an upper-case request id |
| 4 | 9df4843 | 0 | 3 | 6 | 2752dcd | Silent database connections stayed in the pool |
| 5 | 2752dcd | 0 | 3 | 2 | e93b7ea | A borrower without income could be submitted, but never assessed |
| 6 | e93b7ea | 0 | 2 | 3 | 611d712 | Checking a long audit chain held up every request |
| 7 | 611d712 | 0 | 1 | 1 | 9506150 | An assessment and a save of its borrower deadlocked |
| 8 | 9506150 | 0 | 1 | 4 | 56dd1fc | A slow logout signed out the next person |
| 9 | 56dd1fc | 0 | 3 | 5 | 1d616da | 60 downloads at once took one process from 116 to 1,264 MB |
| 10 | 1d616da | 0 | 1 | 2 | e2b0348 | A killed migration blocked every later one until a manual repair |

No round found anything critical. All high and medium findings are fixed. PROGRESS.md lists every finding; the low ones that were left are under "Open problems".

**Rounds 9 and 10 in full**

- Round 9, medium: downloads without a memory limit (now eight at once, then 503); no start while MongoDB is down; `/metrics` failed as a whole when one store was down.
- Round 9, low: a late logout answer took the next login's cookie; a 502 or 504 of the proxy was shown as a refusal; drift alerts on a handful of applications; an upload cut off by the client was logged as a server failure. Undoing one old migration in two steps breaks the drift metric (known, LG-12, not fixed).
- Round 10, medium: the killed migration. Low: 500 instead of 503 when PostgreSQL's host name no longer resolves; a login dropped when another tab logs out at the same moment.

Reading every changed file for Task 7 found one more: two migration processes at once deadlocked (4256c84).

## Task 7: final checks

The three complete runs and the static checks are from the code of c3d32cf, the last commit before this report. Checks marked * are from e2b0348. After it only `scripts/migrate.js`, tests and notes changed, so they were not repeated locally; CI ran its browser and smoke load jobs again on c3d32cf.

| Check | Result | On main |
|---|---|---|
| lint, format, typecheck, arch, types, cycles, deps, dup, docs, openapi | All pass | |
| Unit, web, integration, three times | 488, 340 and 556 tests: 1384 of 1384 in each run (runs 7 to 9) | |
| Coverage (CI, 09a4c7d) | lines 98.41, statements 96.64, functions 96.98, branches 92.10 % | 97.99, 96.19, 96.26, 90.89 % |
| Mutation score* | 97.98 % | 97.93 % |
| Playwright, three times* | 17 of 17 in each run, on three separate stacks | |
| load:smoke*, load:strict* | Pass, no failed request, no dropped iteration | |
| load:strict against main's image, in turn, twice each | Create p95 21.2 and 22.0 ms; list p95 11.0 and 10.8 ms | 23.0 and 22.9 ms; 10.9 and 11.9 ms |
| ruff, mypy, pytest | Pass, 84 of 84 | The same code |
| mutmut | 0.8994 (796 of 885; floor 0.89) | The same code |
| Upgrade of a database filled by main's code | 1,243 rows in 19 tables unchanged; 59 audit chains intact | |
| Undo of that upgrade, and upgrade again | Schema equal to main's; rows unchanged | |
| Data after a restart of all stores and the API | Kept | |
| CI on c3d32cf | Both runs pass | |

**Runs that failed on the way, and why**

- Three CI runs (two on 1d616da, one on e2b0348) and three local runs of the full suite after round 9 failed. Each cause was found, none was only run again, and all four were in tests:
  - Two new tests of slow readers did not really hold the reader back (CI on 1d616da).
  - A test of the login limit ran across the end of a minute, where the limit starts again.
  - A test left a polling loop behind that disturbed the next one (CI on e2b0348, and once locally). While looking for this, a real but very short gap in the round 10 fix was found and closed (09a4c7d).
  - A timing test of the PDF check judged too early on a busy machine. Its limit is unchanged.
- One earlier CI failure (after round 7) is not fully explained: a registration got 503. A real defect that fits was fixed, but that it was the cause is not proven.

## Not run, and why

- **Main's mutation test locally.** Its configuration would have taken about 118 hours here. Main's score is from its own CI run on f77f7a3, and so is main's coverage.
- **mutmut and the Python checks after round 9.** `intelligence/` is the same as on main.
- **The capacity test after Task 5.** Later commits were compared with main by load:strict only, at 6 iterations/s.
- **A PDF linearized by Acrobat itself.** None was at hand.
- **15 minutes at 50 requests per second** (NFR-PERF-01) is still unmeasured, as before this run.

## Open problems

1. **The fixes of round 10 have not been reviewed** by anybody but their author. Every round so far found something, so another probably would too.
2. **Known limits, left on purpose:** undoing one migration in two steps breaks the drift metric (LG-12); the password-change migration holds up logins while it checks its rows (LG-15); of more than five logins of one account at once, some are refused (LG-17); the web app enters rupees only (LG-13).
3. **PDFs the check refuses although viewers open them:** links to local files (LG-7) and files with damaged tables (LG-8).
4. **There is still no email service.** An operator creates each reset link.
5. **On the owner's computer, two MongoDB servers use port 27017:** Docker's, and one installed in Windows (8.3.2). `localhost` can reach either, so earlier local test runs may have used the wrong one. The Windows server holds leftover test databases (`credx_test`, `credx_shard4`, `credx_shard6`, `credx_lg_2`, `credx_lg_5`, `credx_lg_6`, `credx_review`). They were not deleted.
6. **Also left in Docker:** the databases `credx_lg_1` to `credx_lg_6` and `credx_scratch_probe`, and the images `credx-api:lg-*` and `credx-web:lg-*` from earlier parts of this work.
