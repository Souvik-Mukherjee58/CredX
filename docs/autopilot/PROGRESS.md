# Progress: "last-gaps" run (branch `last-gaps`)

The prompt is [LAST-GAPS-PROMPT.md](LAST-GAPS-PROMPT.md), word for word. A task is
ticked only when it is committed and its tests pass. The previous run's progress
file is in git history (commit f77f7a3).

## Setup
- [x] `last-gaps` created from origin/main (f77f7a3) in the worktree `A:\CredX-last-gaps`.
      `A:\CredX` held one uncommitted change that this run did not make: the newline at
      the end of `docs/autopilot/PROGRESS.md` is gone. It was left as it is.
- [x] Draft pull request opened: #5

## Tasks
- [x] Task 1 Ended sessions stop working at once (d91aac4)
- [x] Task 2 A safe way back for a forgotten password (d91aac4; the runbook's commands were run)
- [x] Task 3 Two known gaps (FP-13 invitations, FP-14 dates of birth) (6d18cb7)
- [x] Task 4 A PDF check that fails closed (0f8e735, 8e766a5)
      The owner's reviewer found that d91aac4 refused every linearized file. Fixed in 8e766a5.
      Real files made in containers (LibreOffice 7.4, pdfLaTeX, ReportLab 5.2.0, img2pdf 0.6.3,
      pypdf 7.4.2, Matplotlib 3.11.2) with the ten older fixtures: 35 files, each also through
      qpdf 12.2.0 linearized and not, with and without object streams: 175 of 175 accepted
      (150 of 175 once linearized files were accepted, before the private names). 8 of 8
      linearized files with a script, an attachment, a launch action or a false /H refused.
      Not tested: a file linearized by Acrobat itself; none was at hand.
- [x] Task 5 Find and move the real scaling limit (e7df5d1; docs/operations/capacity.md)
- [ ] Task 6 Independent review until it is really clean (ten rounds done, goal not reached)
      - Round 1 (whole system at 8193d86 plus Task 5): 2 high, 1 medium, 4 low; all fixed, each
        with a test that failed first.
        1. High: a draft could move to, and be submitted for, a product that does not accept
           its borrower's type.
        2. High: the password-change migration could not be undone once somebody had changed a
           password (LG-11).
        3. Medium: conditions typed for a decision other than the conditional approval were
           dropped without a word.
        4. Low: saving the organization settings deadlocked with audited work.
        5. Low: a link that was cut short gave only "Something went wrong."
        6. Low: a session that ended during a save lost the form without an explanation.
        7. Low: two outage tests of the submission consumer no longer tested the outage.
      - The owner's reviewer found number 7 from CI (runs 56 and 57 on 4173c92) as well: Task 5 was
        ticked and pushed after a partial run. The tests now use a real client whose connections are
        refused; two more outage tests, which accepted any error, now name the one they mean. From
        here on the full suite runs before every push.
      - Round 2 (9c6a1c2): 2 medium, 4 low; five fixed, each with a test that failed first.
        1. Medium: a checker could not enter the justification that approving against DECLINE needs.
        2. Medium: audit events did not name the session (threat T-18).
        3. Low: a login that overlapped a deactivation left a session that worked again after a
           reactivation.
        4. Low: after a late answer of Redis, retries with the same key were refused for 30 seconds.
        5. Low: undoing the drift function's migration to a boundary no release had leaves it broken.
           Not fixed (LG-12).
        6. Low: any three letters were accepted as a currency (LG-13).
      - Round 3 (0f62149): 1 high, 6 low, and one suspicion that a test then confirmed; six fixed,
        each with a test that failed first.
        1. High: anybody, also signed out, could break a tenant's audit chain with a request id in
           upper case (LG-14).
        2. Low: submit, withdraw and assess went through when the permission was lost meanwhile.
        3. Low: after an assignment the page could go on naming the person who had the case before.
        4. Low: what was typed while a product was being created was dropped without a word.
        5. Low: the cursor of the assignee list put a person's name into the request log.
        6. Low: the web app enters rupees only, whatever the organization's currency. Not changed
           (LG-13).
        7. Low: the password-change migration blocks logins while it checks rows. Not changed (LG-15).
        8. Suspicion, confirmed: an event was lost when Redis restarted between its publish and the
           record of it (migration 20261229000003).
      - Round 4 (9df4843): 3 medium, 6 low; eight fixed, each with a test that failed first.
        1. Medium: PostgreSQL connections that went silent stayed in the pool, so the API could not
           work again until TCP gave up.
        2. Medium: an upload, and the worker's sweep, waited forever for a MongoDB that stopped
           answering. Redis had the same gap; it is closed too.
        3. Medium: MongoDB lost while a document was read was reported as a damaged document.
        4. Low: a deactivation of a member with open invitations could deadlock with a withdrawal.
        5. Low: a logout with the cookie of a session in another organization left that one alive.
        6. Low: a read-only or full database gave 500 and used up the consumer's attempts.
        7. Low: the web app enters rupees only: known (LG-13).
        8. Low: after a saved action the page stayed busy, and asked before leaving, until the read
           after it had ended.
        9. Low: a download cut off half-way showed the browser's own error.
      - Round 5 (2752dcd): 3 medium, 2 low; four fixed, each with a test that failed first.
        1. Medium: a borrower with an income of 0 could be submitted but never assessed (500).
        2. Medium: a password-reset link did not work in a browser that still had a session.
        3. Medium: text typed on the invitation, login and register pages was lost when the first
           refresh found a session.
        4. Low: the password-change migration blocks requests while it checks rows: known (LG-15).
        5. Low: a product with a minimum amount of 0 was refused with a false reason.
      - Round 6 (e93b7ea): 2 medium, 3 low (one rated "low/medium"); four fixed, each with a test that
        failed first.
        1. Medium: after a start without the API, a login and then a logout said "You have not been
           logged out".
        2. Medium: checking a long audit chain held up every other request (6 s at 300,000 events) and
           read all of it into memory. It now reads 1,000 events at a time.
        3. Low: the PDF check did not see a forbidden action (such as Hide) in an array behind a
           reference. Scripts and program starts there were refused already.
        4. Low/medium: an index left half built by a stopped migration was taken for finished when the
           migrations ran again.
        5. Low: undoing the drift function's migration in two steps breaks it: known (LG-12).
      - Round 7 (611d712): 1 medium, 1 low; both fixed, each with a test that failed first.
        1. Medium: an assessment and a save of its borrower at the same moment deadlocked, and one of
           the two got 503. Loan products, applications, cases, members and users were locked in the
           same way and are changed as well; for products a test showed no deadlock before either.
        2. Low: a token refresh whose answer was cut off showed a raw JavaScript error.
      - CI on 9506150: the pull-request run passed, the push run failed because one registration got 503
        in a file's setup. Only the 250 ms limit for Redis fits the time that passed (359 ms for the
        whole file). A test then showed a real defect there: a process that was busy itself for that
        long gave up on an answer that had already arrived. Fixed. Whether that, or a short stall of
        Redis, was the cause in CI is not proven: the refusal left no log line. It does now.
      - Round 8 (9506150): 1 medium, 4 low; three fixed, each with a test that failed first.
        1. Medium: a logout that was still waiting signed out the person who had logged in in another
           tab meanwhile.
        2. Low: logging out in two tabs at once warned that the session might still be open.
        3. Low: the refusal of a member change was lost when the list was turned to its next page.
        4. Low: undoing the drift function's migration in two steps breaks it: known (LG-12).
        5. Low: of more than five logins at once with the right password some are refused. Not changed
           (LG-17).
      - The laptop switched off after round 8. The working tree was clean, so nothing of round 9 was lost
        or had to be dropped. Full suite after the restart: 1363 of 1363 passed.
      - Found while reading every changed file for Task 7, before round 9: two migration processes at once
        deadlocked when one was building an index (the clean-up of round 6 took it for left half built),
        and either could fail. One at a time now; the second is refused. The test failed first.
      - Round 9 (56dd1fc): 3 medium, 5 low; seven fixed, each with a test that failed first.
        1. Medium: downloads had no limit: 60 at once of a 19.5 MB file took the process from 116 MB to
           1,264 MB. Eight at once now, then 503; a reader that stops reading is cut off.
        2. Medium: the API and the worker could not start while MongoDB was down. The driver also never
           recovers from a failed first connection, so that is now repeated in the background.
        3. Medium: `/metrics` failed as a whole while Redis or PostgreSQL was down.
        4. Low: the late answer of a slow logout took the cookie of the person who had logged in in
           another tab meanwhile.
        5. Low: a 502 or 504 of the proxy was shown as a refusal; the write may have been saved.
        6. Low: the drift alert fired on a handful of applications (LG-18).
        7. Low: undoing the drift function's migration in two steps breaks it: known (LG-12).
        8. Low: an upload cut off by the client was logged as a failure of the server.
      - CI on 1d616da failed: two new tests about slow readers did not really hold the reader back. They
        passed on Windows by their timing only. They now hold the answer itself, and fail when the limit
        or the cut-off is taken out. The code of the application did not change.
      - The full suite before that push failed once: the test of the shared login limit began at 04:27:59.544
        and ran into the next minute, where the limit starts again, as documented. It now starts early
        enough in a minute; two others with the same weakness use a clock that stands still.
      - Round 10 (1d616da), the last: 1 medium, 2 low; all fixed, each with a test that failed first.
        1. Medium: a migration process that was killed left the lock of knex taken, so every later
           migration was refused until somebody changed the database by hand.
        2. Low: PostgreSQL whose host name no longer resolves (a stopped container) gave 500, not 503.
        3. Low: a login on its way was dropped when another tab logged out in the same moment.
      - CI on e2b0348: the pull-request run passed, the push run failed in the new test of the killed
        migration. The first explanation, a killed session that is still listed as active after its locks
        are free, is real (8 of 3,411 kills; fixed in 09a4c7d, which asks for locks), but it was not the
        cause: the test failed again locally. The cause was the test before it, which left a loop behind
        that kept querying as the migration role. With the loop 3 of 4 runs of the file fail, without it
        none of 4 (the test repeated 26 times in each).
      - A timing test of the PDF check failed once on a busy machine (growth 10.2, limit 9). Measured
        alone the check is linear (5 to 20 MB: 4.6 times). The test now measures again before it judges,
        with the same limit, and still fails for a check with a quadratic part.
      - **The goal of two clean rounds in a row was not reached.** No round was clean, and nobody has
        reviewed the fixes of round 10.
- [x] Task 7 Final checks (results in FINAL_REPORT.md)
- [x] Report (FINAL_REPORT.md)
