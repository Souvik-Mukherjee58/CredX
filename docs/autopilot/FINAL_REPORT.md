# Final report: "final-polish" run (branch `final-polish`, 2026-12-27)

All tasks A1 to D3 are done. The five review rounds are used up, and the last one still found two medium problems. Both are fixed and tested, but no fresh reviewer has looked at the code since, so the goal "one full round finds nothing medium or higher" was **not** reached.

Nothing was merged, deployed or pushed to `main`, and no pull request was opened. All data was synthetic. Decisions for the owner: [DECISIONS-PENDING.md](DECISIONS-PENDING.md), FP-1 to FP-16. The previous run's report is in git history at `6601985`.

## Tasks

| Task | Status | Commits | Main tests | Measured or proved |
|---|---|---|---|---|
| A1 Cached data between users | Done | 54e6a8d | `session-isolation` | Slow API, unmasked data, late answers, second tab |
| A2 Session start, return path | Done | 79d0584 | `session-start`, `session-retry`, `client` | Only 401 ends a session; outside addresses are refused |
| A3 Honest page states | Done | d1c4622, 01abeea | `page-states` | Four states on every list, detail and picker; time limits; conflicts keep typed text |
| A4 Silent cut-offs | Done | 9333449, a92e534 | `pickers`, `underwriting-assignees` | Tested above each old cut-off |
| A5 Database time limits | Done | b0071b6 | `database-limits`, `unavailable` | Real PostgreSQL: held lock, slow statement, exhausted pool; 503, no partial write |
| A6 Start-up and shutdown | Done | b0071b6, 771aa2f | `signals`, `health`, `submission-consumer` | Real processes and signals; total deadline; a second signal cuts connections |
| B1 Typed web app | Done | 484140d | `npm run typecheck`, in CI | Strict; no `any` or ignore comments. Added `@types/react` and `@types/react-dom`, the two packages the task allowed |
| B2 Password change | Done | cc9d6d3 | `password-change`, `account` | Races with refresh and login; other sessions end in the same transaction |
| B3 Underwriting screens | Done | 6e1c898 | `underwriting-worklist` | Reference, amount, assignee, waiting time, My cases, who decided |
| B4 Display | Done | d52e80c | `labels`, `display`, `layout.spec` | 360, 768 px and desktop; a missing label fails a test |
| B5 Browser tests | Done | 4d5e55e | 17 browser tests | All nine journeys asked for, and axe on loading and error states |
| B6 Consistency | Done | 74a931d | `refusals`, `openapi` | One test visits every route: no token, no permission, another tenant |
| C1 Fewer round trips | Done | 7f011eb | `round-trips` | See below |
| C2 Failure combinations | Done | 95d319e | `failures`, `redis-data-loss` | See below |
| C3 Operations | Done | 9d4976d | `observability`, `audit-chain` | Every runbook command was run |
| D1 Bug hunt | Done, goal not reached | 629c302, 16a003c, a70be50, 5221980, 7b7bc71, 4653d9b | 12 new test files | Five rounds, below |
| D2 Readability | Done | 3a78cc6 | Whole suite | No change in behaviour |
| D3 Final checks | Done | 8f28522, 9e3d7a6 | Below | Below |

### C1: statements and capacity

| Route | Statements before | After |
|---|---|---|
| Create application | 19 | 13 |
| Submit | 19 | 14 |
| Assess | 48 | 36 |
| Claim | 18 | 13 |
| Decide | 28 | 19 |

- **Capacity, same machine, 250 requests/s offered, three runs each:** one API process went from 153.0, 155.1 and 119.5 to 160.8, 164.0 and 134.4 per second (5 to 12 % more). Two processes went from 229.3, 216.7 and 223.4 to 236.8, 210.9 and 225.0: no gain.
- **Two indexes, 990,000 applications and 890,000 cases:** queue 40.8 to 0.15 ms, my cases 52.9 to 0.18 ms, my open cases 9.1 to 0.60 ms, oldest unclaimed 170 to 1.2 ms.

### C2: old and new version together

177 applications were submitted and decided while both versions served requests during the migrations. None was refused, lost or given two cases, 239 retries crossed versions with the right answer, and the audit chain is valid ([evidence](../evidence/final-polish/mixed-versions.txt)).

## Review findings (D1)

Each round had a new reviewer agent that saw only the source. No round found anything critical or high. They found 60 problems: 27 medium and 33 low. All are fixed, each with a test seen to fail on the old code.

| Round | Medium | Low | Fixed in |
|---|---|---|---|
| 1 | 9 | 8 | 629c302, 16a003c |
| 2 | 8 | 7 | a70be50 |
| 3 | 3 | 9 | 5221980 |
| 4 | 5 | 5 | 7b7bc71 |
| 5 | 2 | 4 | 4653d9b |

(Round 4's fifth low finding is a remark on how to fix the others, and is counted.)

**Round 1, medium**
- A borrower could be deleted while an application was being created for them.
- PDFs with a colour profile were refused.
- A Redis outage of more than four minutes sent events to the dead letters.
- An upload whose commit answer was lost also lost its file.
- Pressing Create again after a lost answer made a second application.
- Calculators could show an older answer.
- Leaving during a save was not guarded.
- A saved organization was reported as failed.
- Text typed during a save was lost.

**Round 1, low:** currency changeable after amounts existed; upper-case ids; two invitations accepted at once gave 500; malformed requests gave 500; oversized uploads were cut off without an answer; a login in another tab could log this one out on 503; income and legal name could not be emptied; old invitation links and stale questions stayed on screen.

**Round 2, medium**
- Blank bureau fields were sent as 0.
- A repeat after a lost answer was blamed on someone else.
- The lock for a repeated request was released when the client disconnected.
- A saved record was shown with its old values.
- PDFs with an attached file could pass the scan.
- PDF objects hidden inside another stream could pass the scan.
- A failed "Show PAN" replaced the whole page.
- A document could be added to a deleted borrower.

**Round 2, low:** raw JSON shown on a search; two simultaneous invitations gave 500; more Redis errors counted as failed attempts; saving a limit could silently do nothing; a retry gave up when the token expired too; a newly chosen file was cleared; the password message promised too much, and CSV files that are not text were accepted.

**Round 3, medium**
- The repeat of an edit after a lost answer was still blamed on someone else.
- The first error on a page hid the second.
- A PAN shown once was visible on the next visit without an audit entry.

**Round 3, low:** three or more simultaneous invitations gave 500; an expired invitation blocked an admin; a removed owner could finish a waiting role grant; a login could be undone by another tab's refresh; an identical new application returned the old one; a slow logout left the page visible; "already claimed" offered no reload; calculators kept a result beside changed numbers; the header kept the old organization name.

**Round 4, medium**
- PDF objects hidden behind a comment and a space passed the scan.
- A different action after a lost answer was blamed on someone else.
- Work that was saved looked failed when the next read failed.
- After staying on a page with later text, nothing said the save had worked, and an application could be created twice.
- Leaving during an upload was not guarded.

**Round 4, low:** a leading space in the name filter gave an error; two actions of one panel could run at once; text in a closed panel still triggered the leave question; the conflict message claimed more than the app knows; uploads with the file name before the field name were refused.

**Round 5, medium**
- A slow read that began before a save replaced the saved values on screen.
- An object stream with its filter under the short key `/F` passed the PDF scan.

**Round 5, low:** a relay past its lease could dead-letter an event already published; an old search's error covered a newer result; "Password changed." stayed after a refused attempt; a missing borrower did not get the focus.

**Pattern to know about:** three of the five rounds found a new way past the PDF scan (all medium, because files are only ever served as downloads). It should be treated as one layer of protection, not proof that a file is safe.

Two observations were left as they were, for you to decide: an invitation stays valid after its inviter is deactivated (FP-13), and dates of birth in the future are accepted (FP-14).

## Final checks (code at 4653d9b)

| Check | Result |
|---|---|
| lint, format:check, typecheck, check:arch, check:types, check:cycles, check:deps, check:dup, docs:check, openapi:check | Pass |
| Unit | 298 tests, passed 3 of 3 runs |
| Web | 297 tests, passed 3 of 3 runs |
| Integration | 471 tests, passed 3 of 3 runs |
| Playwright | 17 tests, passed 3 of 3 runs |
| Coverage | 1066 tests; lines 97.81 %, branches 91.17 % |
| load:smoke | Pass, 0 errors |
| load:strict | Pass: list p95 10.8 ms, create p95 20.1 ms, login p95 262 ms, 0 errors, 0 dropped |
| Data after a restart | Pass |
| Mutation, JavaScript | 97.94 % (it was 95.30 % at the start); 18 mutants survive, 3 have no coverage; minimum 95 |
| ruff, mypy, pytest (84) | Pass |
| Mutation, Python (mutmut) | 0.8994, floor 0.89 |
| Clean clone | `npm ci`, `env:local`, `stack:up` start everything healthy; a browser journey and the unit tests pass there |
| GitHub CI | Green: [run 52088491410](https://github.com/Souvik-Mukherjee58/CredX/actions/runs/52088491410) (static, integration, e2e, security, ml). No run on this branch failed |

README corrections (9e3d7a6): it now names the worker, the web tests, the browser install and the real coverage floor.

**Tests whose expected result changed on purpose**
- **Wording:** browser and page tests expect plain labels instead of raw codes (B4), the new conflict message (FP-15) and the new password message.
- **Behaviour:** a failed logout now signs out locally, and only 401 ends a session (A2); an emptied legal name is sent as empty.
- **Test data:** one assignment test's simulated answer now matches the next read.

No threshold was lowered and no test was skipped. `tools.jsx` was split into the dashboard and calculators pages.

## Not run, and why

- **CI's mutation job and `load:strict` in CI:** they run only on pushes to `main`. Both passed locally.
- **mutmut on the very last commit:** it ran at 3a78cc6 in the Linux image that CI uses; the Python code has not changed since.
- **Integration repeats in one process:** the three repeats ran in three parallel parts, each part with its own database. The coverage run was a fourth pass, in one process.
- **Capacity on separate machines:** the API, the load generator and PostgreSQL shared one computer.

## Open problems

- No known critical, high or medium defect. Given the pattern of the rounds, a sixth review would probably find a few more small ones.
- A user who forgets the password cannot get back in without the operator (FP-7, as instructed).
- Two API processes gain nothing from C1; the limit there is still open.
- `npm audit` reports nothing high; the lower-severity notices remain.
