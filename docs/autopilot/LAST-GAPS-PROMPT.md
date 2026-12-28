You are working in A:\CredX. Complete every task below without stopping. The owner is away: do not ask questions. When a choice is needed, take the safest option and record it in docs/autopilot/DECISIONS-PENDING.md.

SETUP
1. Run git status. Never discard changes you did not make; if there are any, record them and work in a separate git worktree.
2. git fetch origin. If branch `last-gaps` exists, continue on it. Otherwise create it from origin/main.
3. First commit: save this whole prompt word for word in docs/autopilot/LAST-GAPS-PROMPT.md, and put one checkbox per task in docs/autopilot/PROGRESS.md. Tick a task only when it is committed and its tests pass. If your context is reset, read both files and continue.
4. After the first finished task, push the branch and, if the gh tool is signed in, open a draft PR against main. Push after every finished task (normal push, never force) and check CI. Never merge or mark the PR ready.

RULES
- No new technologies, services or npm/pip dependencies. Synthetic data only.
- Never push to main, deploy, force-push or rewrite history.
- Never lower a threshold, skip or delete a test, or weaken a security check to get green.
- Never edit an applied migration; add a new one. Old and new API versions must work together during a rollout.
- For every bug or gap: write a failing test, see it fail for the right reason, fix it, see it pass.
- Make the smallest clear change. No rewrites and no features beyond these tasks.
- If a task is blocked after three real attempts, record why and continue.

TASK 1. Ended sessions stop working at once
Access tokens of ended sessions still work for up to 15 minutes. Password change, logout, logout-all, refresh-token reuse, deactivation and organization suspension must end access on the very next request.
- Bind each access token to its session (refresh-token family) and check that the session is alive inside the access check that already runs on every request. Do not add a database round trip: the statement limits in round-trips.test.js must not rise. Do not cache the answer.
- After a password change, the session that made the change keeps working and all others stop.
- Tokens issued before this release have no session claim: treat them as expired, so the web app refreshes silently and nobody is logged out. Test old and new API versions side by side in both directions.
- The web app must end cleanly on a revoked session, without a refresh loop, and must not lose the return path rules.
- Tests: for every way a session can end, another session's access token gets 401 on its next request; a request racing the revocation has one clear outcome; another user's and another organization's sessions are untouched.
- Update the ADR, authentication and threat-model documents, OpenAPI, and every screen text that says "15 minutes".
- Compare load:strict and the capacity test before and after.

TASK 2. A safe way back for a forgotten password
There is no email service, so do not pretend there is one.
- Add an operator command (a script, not an API route) that creates a single-use reset link for one user: random token stored only as a hash, valid for 30 minutes, replacing any earlier unused one, with the operator's name and a reason required and audited. The token is printed once and never logged.
- Add a public page and route to set a new password with that link: same password policy, strict rate limit, one identical answer for unknown, used and expired tokens, token kept in the URL fragment only and removed from the address bar.
- Success ends every session of the user, clears the lockout, and does not log them in.
- An organization admin must not be able to reset a user's password, because one user can belong to several organizations.
- The login page says how to get help, without promising an email.
- Tests: reuse, expiry, two uses at once, a newer link, a deactivated user, a race with login and with a normal password change, nothing secret in logs or audit. Add a runbook that includes checking the person's identity, and run its commands.

TASK 3. Two known gaps
- Decision FP-13: when a member is deactivated or loses the right to invite, their unused invitations stop working. Cover the race with someone accepting at that moment.
- Decision FP-14: refuse a date of birth in the future or impossibly old, using the organization's date, in the contracts, API and form. Do not invent a minimum age rule. Existing rows must stay readable and editable.

TASK 4. A PDF check that fails closed
Three review rounds each found a new way past the scan, so blocking known bad patterns is not enough.
- Change the approach from "refuse what looks dangerous" to "accept only what is fully understood". Every object, stream, filter and name must be parsed under a small documented set of allowed structures. Anything unknown, ambiguous, duplicated, hidden or unparsed is refused with a clear reason. Remove the old rules this replaces.
- Keep the time, memory and concurrency limits, and linear running time.
- Build a set of ordinary PDFs from several real producers using tools already available, and record how many are accepted. Common valid files must still upload.
- With fast-check, take hostile content and apply random changes in spacing, comments, name escapes, filter names, nesting, stream wrapping and incremental updates. None may pass. Keep every earlier bypass as a regression test.
- Confirm that downloads are always attachments with nosniff and a safe type, whatever the scan says.

TASK 5. Find and move the real scaling limit
Two API processes gained nothing from the last run, and a third added about 5 %.
- Measure before changing anything, with one, two, three and four API processes and at least three runs each: CPU of every process and of PostgreSQL, k6 and Redis; pool waiting time; time each connection is held; lock waits; WAL and commit time; statements per request. Name the limit with evidence.
- Give k6, PostgreSQL and the API fixed, separate CPU shares through existing Docker settings, so the test does not compete with itself. State the hardware and shares.
- Then fix the largest proven cause inside the code or SQL: for example the audit chain head lock, connections held during non-database work, or repeated statements. Do not weaken row-level security, audit order, idempotency or approval rules, and do not only raise the pool size.
- Aim: two processes give at least 1.7 times one process, and three at least 2.2 times, with zero errors and the same or better p95. If the machine itself is the limit, prove it with numbers and report the real result. Never tune the test to reach the number.
- Report a before and after table with every run, not only the best.
- Add a test that fails if the fixed cause comes back.

TASK 6. Independent review until it is really clean
Use a fresh reviewer agent each round. It sees the source only, not your reasoning or earlier findings. Each round covers the whole system, not only this branch: sessions and tokens, reset links, tenant isolation, approvals under concurrent requests, money, idempotency, uploads, crash recovery, migrations with old and new versions, and every page with a slow or failing API.
- Every finding needs a failing test or exact steps. Discard guesses. The reviewer rates severity, and you may not lower it.
- Fix every critical, high and medium finding, and cheap low ones.
- Continue until TWO rounds in a row find nothing critical, high or medium, up to ten rounds. If a fix changes code, the count starts again. If round ten is not clean, say so plainly.

TASK 7. Final checks
- Run and pass: lint, format:check, typecheck, check:arch, check:types, check:cycles, check:deps, check:dup, docs:check, openapi:check, unit, web, integration, coverage, Playwright, load:smoke, load:strict, test:mutation, ruff, mypy, pytest, mutmut.
- Run unit, web, integration and Playwright three times each.
- Coverage and mutation score must not be lower than on main.
- Upgrade a database with data from main's schema, and roll back one step.
- Read every changed file once more: remove dead code, unclear names, and comments that do not explain why.
- Push, wait for CI, and fix the cause of any failure; never just re-run it.

REPORT
Write docs/autopilot/FINAL_REPORT.md and print it: each task with status, commits, tests and measured before and after numbers; every review round with its findings; what was not run and why; open problems. Do not give yourself a score. Do not call anything done that you did not verify.
