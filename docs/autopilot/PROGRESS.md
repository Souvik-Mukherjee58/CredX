# Progress: "Finish CredX" run (branch `sde3-hardening`)

One line per task. A task is ticked only when its commit is on the branch and the branch is green.

- [x] 1 Stuck cases (assign, release on deactivate or role change)
- [x] 2 Stale score (422 while a case is open; case shows its own score)
- [x] 3 Approval limit (product limit, copied to the case, enforced in service and database)
- [x] 4 Conditional approvals (conditions_met action)
- [x] 5 Migrations (rollback one batch, rollback-all guarded, upgrade from main)
- [x] 6 Reliable tests (no fixed wall-clock limits; 5x unit and integration, 3x browser)
- [x] 7 Separate worker database role (credx_worker)
- [x] 8 More than one process (3 API, 2 workers, kill under load, scaling numbers)
- [x] 9 PDF memory limit (refuse --max-old-space-size)
- [x] 10 Tracing one request (request id end to end, consumer metrics)
- [x] 11 Failure recovery (PostgreSQL, Redis, MongoDB outages)
- [ ] Final checks
- [ ] Reviewer rounds
- [ ] Push and CI
- [ ] Report
