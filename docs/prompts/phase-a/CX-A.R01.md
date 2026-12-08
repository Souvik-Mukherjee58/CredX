PROMPT ID: CX-A.R01
ENGINEERING LEVEL: Phase A remediation
TITLE: Invitation acceptance by existing users, and the SDE-1 role-grant rule

1. OBJECTIVE
Close audit findings PA-F-01 and PA-F-02 (both S1). Specify exactly how an invitation is accepted when the invited email already belongs to a CredX user, and define which system roles each role may grant at SDE-1, so that CX-1.07 can be implemented without guessing and without a cross-tenant account takeover or a privilege escalation path.

2. BUSINESS CONTEXT
Users are global and may belong to several organizations (OD-13). Organization registration is public, and at SDE-1 the inviting admin receives the acceptance link (OD-15).

- **Existing users (PA-F-01):** if acceptance could set a password for an existing user, any self-registered tenant admin could take over another tenant's user.
- **Role grants (PA-F-02):** without a role-grant rule, ORG_ADMIN either cannot invite analysts, or can grant itself RISK_MANAGER powers through a second account.

Both are authorization gaps, which the audit rules treat as at least S1.

3. PREREQUISITES
CX-A.07 audit report exists at docs/evidence/phase-a/audit-report.md with findings PA-F-01 and PA-F-02 open. Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (findings PA-F-01, PA-F-02);
- docs/architecture/authentication.md;
- docs/architecture/authorization.md;
- docs/product/03-roles-and-workflows.md (permission matrix, J1, J9);
- docs/product/04-requirements.md (FR-IAM-05, FR-IAM-07, FR-IAM-08, FR-IAM-11, FR-ORG-05);
- docs/architecture/08-api-architecture.md (endpoint catalogue);
- docs/api/openapi.v1.json (AcceptInvitationRequest, InvitationCreate, RoleChangeRequest and the three related paths);
- docs/security/threat-model.md;
- docs/architecture/11-security-architecture.md (SC-09);
- docs/decisions/open-decisions.md (OD-13, OD-14, OD-15).

Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote the current text of:
- authentication.md "Invitation acceptance (FR-IAM-05)";
- authorization.md "Roles";
- the OpenAPI AcceptInvitationRequest schema.

State what is missing, in one line each.

6. FILES AND MODULES EXPECTED TO CHANGE
Change only these, and only under the headings named:
- docs/architecture/authentication.md: "Invitation acceptance (FR-IAM-05)".
- docs/architecture/authorization.md: "Roles", adding a sub-section "Granting system roles (SDE-1)".
- docs/product/04-requirements.md:
  - an added FR-IAM row for role grants, marked "(added CX-A.R01)";
  - an extended acceptance criterion on FR-IAM-05, plus a note in the "IDs added" list.
- docs/product/03-roles-and-workflows.md: J1 "Failure and edge paths", two new bullets.
- docs/api/openapi.v1.json: descriptions of AcceptInvitationRequest, `POST /auth/invitations/accept`, `POST /auth/invitations` and `PATCH /users/{id}/role`. Add new 4xx responses only if they already exist in ErrorCode.
- docs/security/threat-model.md: one new threat row, with the next T-number.
- docs/architecture/11-security-architecture.md: SC-09 text, if it must reference the new rule.
- docs/architecture/13-testing-strategy.md: the "Mandatory suites" row "Role negative tests", extended.
- docs/ENGINEERING_STATUS.md: prompt log row, plus the coverage row for the new ID; mark PA-F-01 and PA-F-02 "Fixed, pending re-audit".
- docs/glossary.md, only if a new term is introduced.

Do not edit the blueprint, the ADRs or any other document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Existing-user acceptance (PA-F-01):
- **Lookup:** after the token is found valid, the service looks up the invitation email in users.
- **New user:** fullName and password are required; the password policy applies; a user is created.
- **Existing user:**
  - the submitted password is verified against the stored argon2id hash and is never written;
  - fullName is ignored;
  - a wrong password returns the same 401 UNAUTHENTICATED as login, counts toward the FR-IAM-04 lockout, and leaves the invitation unused;
  - a locked account returns the same 401.
- **Membership already exists** (active or deactivated) for that user in that organization: 409 CONFLICT, and nothing changes.
- **Audit:** the audit event records whether the user was new or existing, with no PII beyond the user id.
- **Diagram:** update the sequence diagram's alt branches to show these cases.

7.2 SDE-1 role-grant rule (PA-F-02): add a table "Granting system roles (SDE-1)" with rows ORG_OWNER and ORG_ADMIN and columns for each system role. Use these rules unless the documents already contradict them, and if they do, report the contradiction instead of choosing:
- ORG_OWNER may grant every system role.
- ORG_ADMIN may grant CREDIT_ANALYST, UNDERWRITER, SENIOR_UNDERWRITER and AUDITOR. It may not grant ORG_OWNER, ORG_ADMIN or RISK_MANAGER, because RISK_MANAGER holds policies:publish and models:approve, which separate duties from administration.
- Grants come through POST /auth/invitations (role in the body) and PATCH /users/{id}/role.
- A grant outside the table returns 403 FORBIDDEN and writes nothing.
- No user may change their own role: 422 BUSINESS_RULE_VIOLATION. FR-ORG-05 (last owner) still applies.
- State that the SDE-2 custom-role subset rule is separate and applies only to custom roles.
- Add a new FR-IAM ID with an acceptance criterion and verification "API".

7.3 Add a threat row: "Cross-tenant takeover or unwanted membership through invitation acceptance", with controls and verification.

7.4 Record the role-grant table as a refinement of the blueprint (blueprint section 10 lists key permissions only). List it under OD-10 as a related item without changing OD-10's status.

8. ARCHITECTURE CONSTRAINTS
- Keep JavaScript-only, the modular monolith and the existing error codes.
- Add no error code and no permission string.
- Do not change OD statuses.
- Keep the 404 rule for unknown, used or expired invitation tokens.

9. DATABASE MODIFICATIONS
None, apart from documentation. No new table or column is needed. If you find one is needed, stop and report it.

10. API MODIFICATIONS
OpenAPI descriptions and response lists only, as in section 6. No new paths.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
- The existing-user path must never write a password hash.
- The failure response must not reveal whether the email has an account. The 401 for a wrong existing password is the same as login's, and an unknown token is still 404.
- Any choice that weakens this is a finding to report, not a choice to make.

14. ERROR-HANDLING REQUIREMENTS
Use only codes from 08 "Response envelope and error model". Each new rule names its HTTP status and code.

15. TESTING REQUIREMENTS
Name the tests the SDE-1 implementation must add, with requirement IDs in their titles:
- acceptance by a new user;
- acceptance by an existing user with the right password, and with a wrong password (lockout counting);
- acceptance when a membership already exists;
- every disallowed grant for ORG_ADMIN;
- a self role change.

16. PERFORMANCE CONSIDERATIONS
None beyond the existing argon2id target. The existing-user path costs one hash verification.

17. DOCUMENTATION REQUIREMENTS
- **Format:** plain English, tables for rules, and no claims of implementation.
- **IDs:** every new ID is marked "(added CX-A.R01)".
- **Checker:** `node scripts/docs/check-docs.js` must exit 0.

18. ACCEPTANCE CRITERIA
- AC-1 authentication.md "Invitation acceptance (FR-IAM-05)" specifies the new-user, existing-user, wrong-password and existing-membership cases, and states that a password is never written for an existing user.
- AC-2 authorization.md has a "Granting system roles (SDE-1)" table covering all seven system roles for ORG_OWNER and ORG_ADMIN, plus the self-change rule.
- AC-3 04-requirements.md has the new FR-IAM ID with a level, capability, module, acceptance criterion and verification. FR-IAM-05's acceptance criterion covers existing users.
- AC-4 The OpenAPI descriptions match AC-1 and AC-2, and the file still parses.
- AC-5 threat-model.md has the new threat row.
- AC-6 The CX-A.07 checks 7.2a (IDs) and 7.2c (permissions) re-run clean.
- AC-7 The checker exits 0.
- AC-8 git status shows changes only in the files listed in section 6.

19. VERIFICATION COMMANDS
```
node scripts/docs/check-docs.js; echo "exit=$?"
grep -n "Granting system roles (SDE-1)" docs/architecture/authorization.md
grep -n "existing user" docs/architecture/authentication.md
grep -oE "^\| (N?FR)-[A-Z]+-[0-9]{2} " docs/product/04-requirements.md | sort | uniq -d
node -e 'const o=require("./docs/api/openapi.v1.json");console.log(o.paths["/auth/invitations/accept"].post.description)'
git status --short
```

20. EXPECTED EVIDENCE
Checker output, the quoted new sections, the new FR ID row, the threat row, and git status.

21. OUT OF SCOPE
Custom roles (SDE-2), MFA, email delivery, implementation code, and any other finding.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07. Followed by CX-A.R02, then a new CX-A.07 run.

23. EXECUTION PROTOCOL (mandatory)
Before changing anything:
1. Run `git rev-parse --abbrev-ref HEAD` and `git status --short`; report the branch and any uncommitted changes.
2. Inspect the repository structure to depth 3, excluding .git and node_modules.
3. Read existing documentation, starting with docs/blueprint/CredX-Phase-A-Blueprint.md, then docs/README.md, docs/decisions/open-decisions.md and docs/ENGINEERING_STATUS.md.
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

Never fabricate results. If a command was not run, say "not run" and why. Never commit, push or merge.

24. FINAL REPORT FORMAT
Summary, Plan, Changes (files), Verification output, Acceptance criteria (PASS or FAIL with evidence), Open issues and limitations.

