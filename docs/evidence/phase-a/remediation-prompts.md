# Phase A remediation prompts (CX-A.07, round 2)

These prompts come from the round-2 audit in [audit-report.md](audit-report.md). Round-1 prompts CX-A.R01 to CX-A.R04 are in [remediation-prompts-round-1.md](remediation-prompts-round-1.md) and were run.

| Prompt | Findings | Severity | Status |
|---|---|---|---|
| CX-A.R05 | PA-F-22 | S1 | **Required** before the Phase A gate |
| CX-A.R06 | PA-F-10, PA-F-23, PA-F-25 | S2, S2, S3 | Recommended before CX-1.06 and CX-1.12 |

PA-F-24 needs a decision from the product owner, not a prompt; see the audit report "Open decisions". Run each prompt in a new Claude Code session, then run CX-A.07 again in a new session.

---

```text
PROMPT ID: CX-A.R05
ENGINEERING LEVEL: Phase A remediation
TITLE: Role removal, deactivation and every grant route under the SDE-1 role-grant rule

1. OBJECTIVE
Close audit finding PA-F-22 (S1). Specify who may change the role of, or deactivate, a member
according to that member's current role, and bring every route that gives a role (including
POST /users and re-invitation) under the "Granting system roles (SDE-1)" table, so that CX-1.07
can be implemented without guessing and an ORG_ADMIN cannot remove owners or other administrators.

2. BUSINESS CONTEXT
CX-A.R01 added a table of which system roles ORG_OWNER and ORG_ADMIN may grant. It governs only the
role being given.
- Gap 1: ORG_ADMIN holds users:manage, so as written it can set an ORG_OWNER's or another
  ORG_ADMIN's role to AUDITOR, or deactivate them, limited only by the last-owner rule (FR-ORG-05).
- Gap 2: POST /users (users:manage; OD-14 draft "creates an invitation") takes { email, role } but is
  not listed as a grant route.
Authorization gaps are at least S1 under the audit rules.

3. PREREQUISITES
docs/evidence/phase-a/audit-report.md (round 2) exists with PA-F-22 open. CX-A.R01 has been applied
(authorization.md has "Granting system roles (SDE-1)"; FR-IAM-12 exists). Run in a new Claude Code
session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (PA-F-22, PA-F-24);
- docs/architecture/authorization.md;
- docs/product/04-requirements.md (FR-IAM-05, FR-IAM-07, FR-IAM-11, FR-IAM-12, FR-ORG-05);
- docs/product/03-roles-and-workflows.md (permission matrix, J1, "SDE-1 screens and routes");
- docs/architecture/08-api-architecture.md ("Endpoint catalogue");
- docs/api/openapi.v1.json: POST /users, PATCH /users/{id}/role, POST /users/{id}/deactivate,
  POST /auth/invitations, UserCreateRequest, RoleChangeRequest;
- docs/architecture/07-database-architecture.md (memberships, invitations);
- docs/security/threat-model.md (T-37);
- docs/architecture/11-security-architecture.md (SC-09);
- docs/architecture/13-testing-strategy.md ("Mandatory suites", row "Role negative tests");
- docs/decisions/open-decisions.md (OD-10, OD-14).
Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote the current text of:
- authorization.md "Granting system roles (SDE-1)" ("Where grants happen" and rules 1 to 6);
- the OpenAPI descriptions of POST /users, PATCH /users/{id}/role and POST /users/{id}/deactivate.
State in one line each what is missing for (a) changing a member's current role, (b) deactivation,
(c) POST /users, (d) re-invitation of an email with a pending invitation.

6. FILES AND MODULES EXPECTED TO CHANGE
Change only these, and only under the headings named:
- docs/architecture/authorization.md: "Granting system roles (SDE-1)" (routes list and rules).
- docs/product/04-requirements.md: the FR-IAM-12 row (requirement text and acceptance criterion,
  marked "(extended CX-A.R05)"), and a line under "IDs added by CX-A.R01" or a new
  "Changes by CX-A.R05" list.
- docs/product/03-roles-and-workflows.md: J1 "Failure and edge paths" (one bullet), and the
  "Users and invitations" screen row only if its access text must change.
- docs/architecture/08-api-architecture.md: "Endpoint catalogue" rows for POST /users,
  PATCH /users/{id}/role and POST /users/{id}/deactivate (FR IDs and Notes columns only).
- docs/api/openapi.v1.json: descriptions and x-credx-requirements of the three operations above
  and of POST /auth/invitations. Add a 403 response only where it is missing and FORBIDDEN already
  exists in ErrorCode.
- docs/security/threat-model.md: T-37 (threat text, controls, verification, residual risk).
- docs/architecture/11-security-architecture.md: SC-09 text, only if needed.
- docs/architecture/13-testing-strategy.md: "Mandatory suites" row "Role negative tests".
- docs/ENGINEERING_STATUS.md: one prompt-log row; set the PA-F-22 Decision to
  "Fixed, pending re-audit (CX-A.R05)".
Do not edit the blueprint, the ADRs or any other document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Target's current role. Add a rule to "Granting system roles (SDE-1)". Use this rule unless the
documents already contradict it; if they do, report the contradiction instead of choosing:
- An actor may change the role of, or deactivate, a member only if the actor's row in the table
  says Yes for that member's CURRENT role. For a role change, the new role must also be Yes.
- Consequence to state explicitly: an ORG_ADMIN cannot demote, re-role or deactivate an ORG_OWNER,
  an ORG_ADMIN or a RISK_MANAGER. An ORG_OWNER can change or deactivate anyone, subject to the
  last-owner rule (FR-ORG-05) and the no-self-change rule.
- Failure: 403 FORBIDDEN, nothing written, no role_version bump.
- Self-deactivation: state whether a user may deactivate their own membership. Recommended: no,
  422 BUSINESS_RULE_VIOLATION, consistent with rule 4. If you choose otherwise, give the reason.
7.2 Every grant route. Extend "Where grants happen" to list POST /users (while OD-14 keeps option
(b), it creates an invitation and follows the same table) and re-invitation (a new invitation for
an email with a pending one revokes the old one; the actor must be allowed to grant both the old
invitation's role and the new one, otherwise 403 and nothing changes).
7.3 Keep the role list, the permission catalogue and the error codes unchanged. Add no permission.
7.4 Do not decide PA-F-24 (whether ORG_ADMIN may keep granting UNDERWRITER and SENIOR_UNDERWRITER).
Leave the table cells as they are and mention PA-F-24 as an open owner decision in T-37's residual
risk.

8. ARCHITECTURE CONSTRAINTS
- Keep JavaScript-only, the modular monolith, the 16 error codes and the permission catalogue.
- Do not change OD statuses.
- The rule is checked in the service layer, after authorize('users:manage' or 'users:invite').

9. DATABASE MODIFICATIONS
None. If you find a table or column is needed, stop and report it.

10. API MODIFICATIONS
OpenAPI descriptions, x-credx-requirements and response lists only. No new paths or schemas.

11. FRONTEND MODIFICATIONS
None, apart from the screen-row text named in section 6 if needed. UI gating stays display only.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
- No route may give, change or remove a system role outside the table.
- A failed check writes nothing (no membership change, no invitation, no role_version bump, no
  revoked invitation).
- Any rule that lets an ORG_ADMIN reduce an ORG_OWNER's or ORG_ADMIN's access is a finding to
  report, not a choice to make.

14. ERROR-HANDLING REQUIREMENTS
Use only codes from 08 "Response envelope and error model": 403 FORBIDDEN for an actor outside the
table, 422 BUSINESS_RULE_VIOLATION for self-change and the last-owner rule, 404 NOT_FOUND for a
member of another tenant.

15. TESTING REQUIREMENTS
Extend the "Role negative tests" row to name, with FR-IAM-12 in the titles:
- ORG_ADMIN changing the role of an ORG_OWNER, an ORG_ADMIN and a RISK_MANAGER: 403, nothing written;
- ORG_ADMIN deactivating each of those: 403, nothing written;
- ORG_ADMIN calling POST /users with ORG_OWNER, ORG_ADMIN or RISK_MANAGER: 403;
- ORG_ADMIN re-inviting an email whose pending invitation is for RISK_MANAGER: 403, old invitation
  unchanged;
- ORG_OWNER performing each of these: allowed, subject to FR-ORG-05;
- self-deactivation behaviour as decided in 7.1.

16. PERFORMANCE CONSIDERATIONS
None. One extra membership read per role change or deactivation.

17. DOCUMENTATION REQUIREMENTS
- Plain English, rules in tables or numbered lists, no claims of implementation.
- Mark changes "(added CX-A.R05)" or "(extended CX-A.R05)".
- `node scripts/docs/check-docs.js` must exit 0.

18. ACCEPTANCE CRITERIA
- AC-1 authorization.md states the current-role rule for role changes and deactivation, with its
  403 outcome, and the self-deactivation rule.
- AC-2 "Where grants happen" lists POST /auth/invitations, POST /users, re-invitation and
  PATCH /users/{id}/role.
- AC-3 FR-IAM-12's acceptance criterion covers demotion and deactivation of ORG_OWNER, ORG_ADMIN and
  RISK_MANAGER by an ORG_ADMIN (403), and POST /users.
- AC-4 The OpenAPI descriptions of the four operations match AC-1 and AC-2; FR-IAM-12 is in their
  x-credx-requirements and in the matching 08 rows; the file parses.
- AC-5 13 "Role negative tests" names the tests in section 15.
- AC-6 The CX-A.07 checks 7.2a (IDs), 7.2c (permissions, OpenAPI against 08 including FR IDs) and
  7.2f (error codes) re-run clean, and the 7.4 probe P1 now finds the rule.
- AC-7 The checker exits 0.
- AC-8 git status shows changes only in the files listed in section 6.

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
grep -nE "current role|deactivat" docs/architecture/authorization.md
grep -n "POST /users" docs/architecture/authorization.md
node -e 'const o=require("./docs/api/openapi.v1.json");for(const [p,m] of [["/users","post"],["/users/{id}/role","patch"],["/users/{id}/deactivate","post"],["/auth/invitations","post"]]){const op=o.paths[p][m];console.log(m,p,op["x-credx-requirements"],Object.keys(op.responses).join(","),op.description)}'
grep -nE "^\| (POST|PATCH) \| /users" docs/architecture/08-api-architecture.md
grep -oE "^\| (N?FR)-[A-Z]+-[0-9]{2} " docs/product/04-requirements.md | sort | uniq -d
git status --short

20. EXPECTED EVIDENCE
Checker output, the new rule text, the FR-IAM-12 row, the four OpenAPI descriptions, the 13 row,
the T-37 row and git status.

21. OUT OF SCOPE
PA-F-24 (owner decision), custom roles (SDE-2), MFA, OD-14's decision itself, implementation code
and every other finding.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07 round 2. May run before or after CX-A.R06. Followed by a new CX-A.07 run in a new
session.

23. EXECUTION PROTOCOL (mandatory)
Before changing anything:
1. Run `git rev-parse --abbrev-ref HEAD` and `git status --short`; report the branch and any
   uncommitted changes.
2. Inspect the repository structure to depth 3, excluding .git and node_modules.
3. Read existing documentation, starting with docs/blueprint/CredX-Phase-A-Blueprint.md, then
   docs/README.md, docs/decisions/open-decisions.md and docs/ENGINEERING_STATUS.md.
4. Inspect package manifests (package.json, pyproject.toml) if present.
5. Inspect the documents named in section 4.
6. List what already exists within this prompt's scope.
7. Identify constraints and dependencies on earlier prompts.
8. Identify what could regress (existing content, links, IDs).
9. Compare the requested scope with what exists.
10. Write a concise plan in your reply, then proceed.
While working:
- Write only the files allowed in section 6.
- Never propose TypeScript, .ts or .tsx files, Next.js, NestJS, Redux, generative AI, LLMs, RAG, AI agents, LangChain, OpenAI or Anthropic APIs, computer vision or OCR.
- Add no dependencies.
- Invent no facts.
After working:
1. Run `node scripts/docs/check-docs.js` and include its full output.
2. Run every verification command in section 19 and include the output.
3. Run `git status --short` and list every changed or added file.
4. Report evidence for each acceptance criterion.
Never fabricate results. If a command was not run, say "not run" and why. Never commit, push or
merge.

24. FINAL REPORT FORMAT
Summary, Plan, Changes (files), Verification output, Acceptance criteria (PASS or FAIL with
evidence), Open issues and limitations.
```

---

```text
PROMPT ID: CX-A.R06
ENGINEERING LEVEL: Phase A remediation
TITLE: DTI rounding boundary, invitation-acceptance edge cases and FR-IAM-12 traceability

1. OBJECTIVE
Close audit findings PA-F-10 (S2, DTI cap boundary), PA-F-23 (S2, invitation-acceptance edge cases)
and PA-F-25 (S3, traceability tags), so that CX-1.06 and CX-1.12 can be implemented without
guessing. These are recommended, not gate-blocking.

2. BUSINESS CONTEXT
- PA-F-10: the SDE-1 DTI calculator caps only an exact ratio of 1000 or more, but rounds half-even to
  4 places afterwards. A ratio of 999.99996 is not capped and rounds to "1000.0000", which breaks the
  DtiResult pattern and would overflow NUMERIC(7,4) at SDE-2. `capped` is described as always present
  but is optional in OpenAPI.
- PA-F-23: there is no email-ownership proof at SDE-1, and the inviting admin holds the acceptance
  link. The "Not revealing whether an account exists" paragraph is untrue for the token holder (400 for
  a new email without fullName versus 401 for an existing one). From SDE-2, acceptance by an existing
  user returns a session without the MFA step.
- PA-F-25: FR-IAM-12 is missing from two traceability places, and a rate-limit test is tagged with
  NFR-SEC-09 (safe errors).

3. PREREQUISITES
docs/evidence/phase-a/audit-report.md (round 2) exists with these findings open. Run in a new Claude
Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (PA-F-10, PA-F-23, PA-F-25), and command-output.txt
  sections 7.2k and 7.4;
- docs/architecture/financial-data-architecture.md;
- docs/architecture/authentication.md;
- docs/product/04-requirements.md (FR-FIN-02, FR-IAM-05, FR-IAM-09, NFR-SEC-09);
- docs/security/threat-model.md (T-24, T-37);
- docs/architecture/08-api-architecture.md ("Rate limits", "Endpoint catalogue");
- docs/architecture/authorization.md (header);
- docs/api/openapi.v1.json: DtiRequest, DtiResult, AcceptInvitationRequest,
  POST /auth/invitations/accept.
Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote:
- the "SDE-1 calculator cap" bullet and the storage bullet in financial-data "Ratios";
- DtiResult;
- the acceptance-rules table;
- the "Not revealing whether an account exists" paragraph.
State in one line each what is wrong.

6. FILES AND MODULES EXPECTED TO CHANGE
- docs/architecture/financial-data-architecture.md: "Ratios" (storage bullet, calculator cap bullet,
  the D-case table).
- docs/api/openapi.v1.json: DtiResult (required list, description); AcceptInvitationRequest and
  POST /auth/invitations/accept descriptions.
- docs/architecture/authentication.md: "Rules for every authentication response" and
  "Invitation acceptance (FR-IAM-05)".
- docs/security/threat-model.md: one new threat row (next T-number) for missing email-ownership proof,
  or an extension of T-24 or T-37 if that fits better (say which and why).
- docs/product/04-requirements.md: FR-FIN-02 acceptance criterion (only if the cap must be named
  there) and NFR-SEC-09 (only if its wording must name the accepted exceptions).
- docs/architecture/08-api-architecture.md: "Endpoint catalogue" FR IDs for POST /auth/invitations and
  PATCH /users/{id}/role (add FR-IAM-12, unless CX-A.R05 already did), and the "Tests implied" line
  under "Rate limits" (requirement tag).
- docs/architecture/authorization.md: the "Requirements:" header line (add FR-IAM-12).
- docs/ENGINEERING_STATUS.md: one prompt-log row; set the Decision of PA-F-10, PA-F-23 and PA-F-25 to
  "Fixed, pending re-audit (CX-A.R06)".
Do not edit the blueprint, the ADRs or any other document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 DTI (PA-F-10):
- Apply the cap to the value after half-even rounding to 4 places. A rounded value of at least
  1000.0000 returns "999.9999" with capped true. Use the same rule for storage (NUMERIC(7,4),
  DTI_CAPPED).
- Replace "the cap never fires below 1000" with the exact rule.
- Add golden case D4: income 100000 paise, obligations 99999996 paise, no proposed EMI, exact ratio
  999.99996, returned "999.9999", capped true.
- Recompute D1 to D4 with Python's standard-library decimal module (throwaway script, not saved) and
  quote the output.
- Make `capped` required in DtiResult.
7.2 Invitation acceptance (PA-F-23):
- Missing fullName: make the response independent of whether the email has an account. Two options:
  (a) validate the request shape so fullName is always accepted and checked only after the password
  check; (b) correct the claim and record the residual signal under T-24. Recommend (a) unless the
  documents contradict it, and say which you chose.
- Email ownership: add the threat (no proof of email ownership before SDE-2; an inviter or a
  registrant can create a global account for an email they do not own). State its SDE-1 residual risk
  and what closes it at SDE-2 (password reset and email delivery under OD-15). Do not add an email
  provider or a new dependency.
- MFA: state that from SDE-2 an existing user who is MFA-enrolled, or who holds an MFA-mandatory role
  (FR-IAM-09, OD-11), completes the MFA challenge before acceptance returns a session (the response
  is then 200 { mfaRequired, mfaToken }), with the membership created only after the challenge
  succeeds.
7.3 Traceability (PA-F-25): add FR-IAM-12 where listed in section 6, and retag the rate-limit order
test with the requirement it verifies. FR-IAM-04 covers the auth routes. For the per-user limit, cite
SC-28 and T-29 rather than NFR-SEC-09.

8. ARCHITECTURE CONSTRAINTS
Keep money and ratios as strings, half-even rounding, the 16 error codes, the existing endpoints and
the dependency register unchanged. Do not change OD statuses.

9. DATABASE MODIFICATIONS
None (NUMERIC(7,4) stays).

10. API MODIFICATIONS
Schema `required` list and descriptions only, as in section 6. No new paths.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None, apart from the throwaway decimal check (not saved).

13. SECURITY REQUIREMENTS
- No change may let the acceptance path write an existing user's password.
- No change may reveal account existence to a caller without the token.
- No change may let a session be issued without MFA where login would require it.

14. ERROR-HANDLING REQUIREMENTS
Use only codes from 08. The DTI cap is never an error.

15. TESTING REQUIREMENTS
Name the tests:
- FR-FIN-02 golden cases D1 to D4;
- FR-IAM-05 acceptance without fullName for a new and for an existing email (same status for both,
  if option (a) is chosen);
- FR-IAM-09 (SDE-2) acceptance by an MFA-enrolled existing user.

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
Mark changes "(CX-A.R06)". `node scripts/docs/check-docs.js` must exit 0.

18. ACCEPTANCE CRITERIA
- AC-1 financial-data "Ratios" caps on the rounded value and has D4, and the decimal output is quoted
  in the final report.
- AC-2 DtiResult requires `capped`, and the file parses.
- AC-3 authentication.md handles a missing fullName as chosen in 7.2, and its "Not revealing" text is
  true.
- AC-4 The threat model covers the missing email-ownership proof, with its residual risk.
- AC-5 authentication.md states the SDE-2 MFA rule for acceptance.
- AC-6 FR-IAM-12 is in the 08 rows and the authorization.md header; the rate-limit test tag is
  corrected.
- AC-7 The CX-A.07 checks 7.2a, 7.2c (including FR IDs) and 7.2k re-run clean.
- AC-8 The checker exits 0, and git status shows changes only in the files listed in section 6.

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
grep -nE "D4|rounded" docs/architecture/financial-data-architecture.md
node -e 'const o=require("./docs/api/openapi.v1.json");console.log(JSON.stringify(o.components.schemas.DtiResult.required));console.log(o.paths["/auth/invitations/accept"].post.description)'
grep -nE "fullName|MFA|mfa" docs/architecture/authentication.md
grep -nE "FR-IAM-12" docs/architecture/08-api-architecture.md docs/architecture/authorization.md
grep -n "Tests implied" docs/architecture/08-api-architecture.md
git status --short

20. EXPECTED EVIDENCE
Checker output, the decimal output for D1 to D4, the changed text, the threat row and git status.

21. OUT OF SCOPE
PA-F-22 (CX-A.R05), PA-F-24 (owner decision), the email provider choice (OD-15), implementation code
and every other finding.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07 round 2. Independent of CX-A.R05, except that both may add FR-IAM-12 to 08: do not
add it twice. Followed by a new CX-A.07 run in a new session.

23. EXECUTION PROTOCOL (mandatory)
Before changing anything:
1. Run `git rev-parse --abbrev-ref HEAD` and `git status --short`; report the branch and any
   uncommitted changes.
2. Inspect the repository structure to depth 3, excluding .git and node_modules.
3. Read existing documentation, starting with docs/blueprint/CredX-Phase-A-Blueprint.md, then
   docs/README.md, docs/decisions/open-decisions.md and docs/ENGINEERING_STATUS.md.
4. Inspect package manifests (package.json, pyproject.toml) if present.
5. Inspect the documents named in section 4.
6. List what already exists within this prompt's scope.
7. Identify constraints and dependencies on earlier prompts.
8. Identify what could regress (existing content, links, IDs).
9. Compare the requested scope with what exists.
10. Write a concise plan in your reply, then proceed.
While working:
- Write only the files allowed in section 6.
- Never propose TypeScript, .ts or .tsx files, Next.js, NestJS, Redux, generative AI, LLMs, RAG, AI agents, LangChain, OpenAI or Anthropic APIs, computer vision or OCR.
- Add no dependencies.
- Invent no facts.
After working:
1. Run `node scripts/docs/check-docs.js` and include its full output.
2. Run every verification command in section 19 and include the output.
3. Run `git status --short` and list every changed or added file.
4. Report evidence for each acceptance criterion.
Never fabricate results. If a command was not run, say "not run" and why. Never commit, push or
merge.

24. FINAL REPORT FORMAT
Summary, Plan, Changes (files), Verification output, Acceptance criteria (PASS or FAIL with
evidence), Open issues and limitations.
```
