# Engineering gates

This document defines how each level is judged: the gate procedure, severity classes, the checks required at every gate, the level-specific criteria, the evidence format and the naming of audit and remediation prompts.

- **Source:** derived from blueprint section 14 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [14 Engineering roadmap](14-engineering-roadmap.md), [13 Testing strategy](../architecture/13-testing-strategy.md), [ENGINEERING_STATUS.md](../ENGINEERING_STATUS.md).

**Pass rule:**
- **Findings:** a level passes only when an audit run in a fresh Claude Code session finds **no open S0 or S1 defects**.
- **Evidence:** every gate check must have evidence attached (command output, test reports, screenshots or benchmark files).
- **Not evidence:** written code is not evidence, and a test that was not run counts as failed.

## Gate procedure (every level)

1. **Audit.** Run the level's audit prompt (`CX-n.A`) in a **new** session. It inspects the repository and does not trust earlier reports.
2. **Map requirements to evidence.** The audit maps each acceptance criterion and each FR and NFR ID for the level to evidence, marked Verified, Partially verified, Not verified or Missing.
3. **Classify findings** by severity (below), each with reproduction steps.
4. **Generate remediation prompts.** A remediation prompt (`CX-n.Rxx`) is generated for every S0 and S1 finding, and for S2 findings the owner chooses to fix.
5. **Remediate and re-audit.** Remediation runs, followed by a re-audit of the affected areas plus the full regression suite.
6. **Record the gate.** The gate is recorded in `docs/ENGINEERING_STATUS.md` with date, commit SHA, evidence links and accepted risks.
7. **Only then** are the next level's prompts generated. **Only a passed gate unlocks the next level's prompts.** No prompt of level n+1 may run while gate n is open.

**Phase A:** CX-A.07 audits these documents in the same way before SDE-1 prompts are written.

## Severity classes

| Severity | Definition | Gate effect |
|---|---|---|
| S0 Critical | Cross-tenant leak, auth bypass, money calculation error, data loss, secret exposure | Blocks the gate; fix immediately |
| S1 High | Broken core journey, missing audit on a financial action, failing CI, untested security path | Blocks the gate |
| S2 Medium | Wrong edge-case behaviour, missing index on a hot query, weak error message, flaky test | Fix, or accept with a dated owner note |
| S3 Low | Naming, docs gaps, minor UX | Tracked as debt |

## Checks required at every gate

| Check | Evidence |
|---|---|
| Functional verification | API journey test output, plus a recorded UI walkthrough (screenshots) |
| Regression | Full Jest and Pytest run; zero failures; skipped and quarantined tests listed and justified |
| Integration | Tests against real Postgres, Mongo and Redis in Docker Compose (not mocks) |
| Security | Isolation suite, role negative tests, npm audit and gitleaks output |
| Database integrity | Migrations run up from empty and from the previous release; constraint tests |
| API contracts | Schema tests on every endpoint's response envelope and error codes |
| Architecture review | No boundary-lint violations; the audit lists deviations from the blueprint and the Phase A documents |
| Performance (SDE-3 and above) | Benchmark report with hardware, data volume, workload, results and limitations |
| Documentation | README run-from-clean verified, ADRs updated, status document current, docs checker exit 0 |
| CI | Green GitHub Actions run on the gate commit (link) |
| Defect assessment | Open findings list with severity and decision |

## Level-specific criteria

| Level | Must be demonstrated |
|---|---|
| SDE-1 | The journey from organization registration to login, borrower creation, application creation, then retrieval, update and withdraw, through both the UI and the API. Isolation suite green. Data persists across a container restart. EMI golden tests green. CI green. |
| SDE-2 | Consent, statement upload, extraction, reconciliation, profile, assessment, underwriting queue, maker-checker approval and rejection, then dossier, all on real data paths. Jobs survive a worker kill. Audit hash chain verifies. RLS blocks a deliberately unscoped query. |
| SDE-3 | Outbox to Kafka delivery with consumer idempotency proven by replay. DLQ handling. PD model trained and evaluated reproducibly (two runs, same metrics). SHAP reasons stored. Drift job runs. NFR-PERF targets measured with a k6 report. Traces visible across API, worker and Python. |
| Staff | Independent architecture review document. Restore drill meeting RPO and RTO with timings. Capacity model checked against SDE-3 measurements. Model approval workflow enforced. Each critical finding has a remediation prompt and is closed. |
| Principal | Threat model reviewed against the built system. Failure-injection results (database, Redis, Kafka and Python outages) with observed behaviour. Fairness and validation report. SLOs with error budgets and alerting. Runbooks exercised. Final production-readiness assessment that separates verified, partially verified, designed-only and aspirational capabilities. |

## Evidence format

**Folder layout:** evidence is stored in the repository under `docs/evidence/<level>/`, created by the audit prompt. Level folders are `phase-a`, `sde-1`, `sde-2`, `sde-3`, `staff` and `principal`.

```text
docs/evidence/sde-1/
  README.md                 # index: check, requirement IDs, file, result, date, commit SHA
  commands/                 # raw command output, one file per check, e.g. 03-isolation-suite.txt
  reports/                  # coverage, audit and contract-test reports
  screenshots/              # UI walkthrough images, named by journey step, e.g. J2-03-borrower-created.png
  benchmarks/               # load and performance reports (SDE-3 and above)
  findings.md               # every finding with severity, reproduction steps and decision
```

**Rules:**
- **Unedited output:** every command output file starts with the exact command, the date, the commit SHA and the environment, and contains unedited output.
- **No real data:** evidence never contains real personal data or secrets. Screenshots use synthetic data only.
- **Indexed:** the `README.md` index links each gate check and each requirement ID to its evidence file.

## Prompt naming

| Prompt | Meaning |
|---|---|
| `CX-A.nn` | Phase A documentation prompts; `CX-A.07` is the Phase A audit |
| `CX-1.nn`, `CX-2.nn` … | Build prompts for SDE-1, SDE-2 and later levels (numbering continues within a level) |
| `CX-n.A` | The level's audit prompt, run in a fresh session |
| `CX-n.Rxx` | Remediation prompts generated from audit findings (`CX-1.R01`, `CX-1.R02`, …), each naming the finding id and its severity |
