# CX-AUTO final report

Date: 2026-12-09. Branch: `autopilot`. Nothing was pushed or merged.

## Where the run ended, and why

**The run stopped at the Phase A gate, on stop condition 4 in section 9 ("3 failed audit rounds at one gate").**

| Round | Commit audited | Verdict | Blocking findings |
|---|---|---|---|
| 1 | 58a6098 | FAIL | PA-F-01, PA-F-02, PA-F-03 (S1). This audit ran outside this run; its files appeared in the repository during the run. |
| 2 | 630dccf | FAIL | PA-F-22 (S1) |
| 3 | 21d928b | FAIL | PA-F-27 (S1) |

**What this means:**
- **STEP B to STEP D did not run:** SDE-1, SDE-2 and SDE-3 were not started.
- **No code exists:** there is no application code, package manifest, Docker file, test or k6 measurement.

**The pattern behind the failures:**
- **Each fix opened a new authorization edge case.** Every round closed its S1, but the next round found a new S1 in the same area: invitations, role grants, then multi-organization sessions.
- **The open edge cases** (PA-F-26, PA-F-27, PA-F-28, PA-F-29, PA-F-24) all come from two owner decisions that this run cannot make: whether users span organizations (OD-13), and what an ORG_ADMIN may do (PA-F-24).
- **Recommendation:** decide those two points before running another round.

## Phase A

- **Gate verdict:** FAIL (round 3).
- **Audit report:** [../evidence/phase-a/audit-report.md](../evidence/phase-a/audit-report.md). Earlier rounds are in the same folder as `*-round-1.*` and `*-round-2.*`.
- **Auditors:** rounds 2 and 3 ran in subagents launched by this session, as CX-AUTO section 6 required. That is weaker independence than a new session, and each report says so. Round 1 ran outside this run.

**Open findings after round 3**, as the round-3 report states them: 0 S0, 1 S1, 5 S2, 11 S3.

| Severity | Findings |
|---|---|
| S1 | PA-F-27: deactivating a member revokes the user's refresh tokens in every organization, not just this one. Remediation prompt CX-A.R07 was written by the auditor and **not run**. |
| S2 | PA-F-26 (self-change: 403 or 422, check order unstated); PA-F-28 (MFA at acceptance for new users, SDE-2); PA-F-29 (no member reactivation); PA-F-24 (owner decision on ORG_ADMIN granting underwriter roles); PA-F-12 (later-level stores without tables). Recommended prompt CX-A.R08 is **not run**. |
| S3 | PA-F-14 to PA-F-21, AP-01, PA-F-30, PA-F-31 |

**Closed during this run (confirmed by the round-2 and round-3 audits):**
- PA-F-01 to PA-F-09 and PA-F-11: fixed by CX-A.R01 to R03;
- PA-F-13: fixed by CX-A.R04;
- PA-F-10, PA-F-22, PA-F-23 and PA-F-25: fixed by CX-A.R05 and R06.

**Accepted risks:** none were added. Two residual signals are documented and accepted in the threat model under T-24 and T-37: account existence visible at invitation acceptance, and no proof of email ownership before SDE-2.

## SDE-1, SDE-2, SDE-3

**Not started.** No gate verdicts and no audit reports exist for these levels.

## NFR-PERF measurements

**None.** No code was built, so nothing could be measured. Every NFR-PERF value in the documents is still a target.

## Decisions

- **Section 2 decisions:** pre-approved in CX-AUTO, but **not applied**. CX-AUTO says to mark them Decided "before you install anything", which would have happened at the start of STEP B. That step was never reached, so every OD in [open-decisions.md](../decisions/open-decisions.md) is still Open.
- **New open decisions:** none were opened. The autopilot recorded one S3 finding, AP-01: a label and requirement-ID mismatch between 08 and OpenAPI, outside the remediation prompts' scope.
- **Owner decisions needed before another audit round:**
  1. **PA-F-24:** may ORG_ADMIN grant UNDERWRITER and SENIOR_UNDERWRITER? This affects maker-checker separation from SDE-2.
  2. **OD-13:** confirm users span organizations. If they do, PA-F-27 (per-organization session revocation) must be fixed by CX-A.R07. If they don't, the design simplifies a lot.
  3. **OD-14:** dropping `POST /users` (pre-approved as option (a)) removes one grant route.

## Branch and commits

- **Branch:** `autopilot`, created from `main` at 58a6098.
- **Run commits (oldest first):**
  - `ae28c7d` round-1 audit import;
  - `882a4fc` setup;
  - `469cbce` R01; `2e38701` R02; `83bc69a` R03; `eaf6f8b` R04;
  - `630dccf` round-1 archive; `1bb851a` round-2 audit; `108d7ba` R05; `b0000e4` R06;
  - `21d928b` round-2 archive; `88d5c5b` round-3 audit;
  - then the stop commit containing this report.

**Commands to review and merge:**

```text
git log --oneline main..autopilot
git diff --stat main..autopilot
git diff main..autopilot -- docs/architecture docs/product docs/security
git checkout main && git merge --no-ff autopilot   # only after review
```

## What was not verified, said plainly

- **SDE-1 to SDE-3:** nothing was implemented, built, tested or measured.
- **Phase A gate:** not passed. The documents still have one open S1 and five open S2 findings.
- **Audit independence:** the two audits in this run were subagents of the building session, not new sessions. The engineering-gates rule asks for a fresh session.
- **Remediation checks:** remediation prompts R01 to R06 were checked by scripted re-runs of the failing checks and by the next audit. Their wording was not reviewed by a person.
- **A self-inflicted defect, caught before commit:**
  - **What happened:** while running CX-A.R06, a JavaScript replacement string containing `` $` `` duplicated part of `financial-data-architecture.md`.
  - **Fix:** the file was restored from HEAD and the edit reapplied, and a scan of all documents for duplicated headings was clean.
  - **Exposure:** earlier commits used the same edit helper. Only this one replacement contained a `$` pattern, and the duplicate-heading and long-line scans found no other damage.
- **Mermaid diagrams:** never rendered.
