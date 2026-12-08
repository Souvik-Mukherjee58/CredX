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

---
