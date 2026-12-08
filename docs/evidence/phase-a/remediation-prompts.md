# Phase A remediation prompts (CX-A.07, round 3)

These prompts come from the round-3 audit in [audit-report.md](audit-report.md).
- **Round-1 prompts** CX-A.R01 to CX-A.R04 are in [remediation-prompts-round-1.md](remediation-prompts-round-1.md).
- **Round-2 prompts** CX-A.R05 and CX-A.R06 are in [remediation-prompts-round-2.md](remediation-prompts-round-2.md).
- All six earlier prompts were run.

| Prompt | Findings | Severity | Status |
|---|---|---|---|
| CX-A.R07 | PA-F-27 | S1 | **Required** before the Phase A gate |
| CX-A.R08 | PA-F-26, PA-F-29, PA-F-28 | S2, S2, S2 | Recommended before CX-1.07 (PA-F-28 is for SDE-2) |

**How to run them:**
- **PA-F-24** needs a decision from the product owner, not a prompt; see the audit report "Open decisions". The S3 findings and AP-01 are tracked as debt.
- **Order:** run CX-A.R07 first, then CX-A.R08, because both edit authorization.md, 06, 13 and the OpenAPI user operations.
- **Sessions:** run each prompt in a new Claude Code session, then run CX-A.07 again in a new session.

---

```text
PROMPT ID: CX-A.R07
ENGINEERING LEVEL: Phase A remediation
TITLE: Deactivation and other tenant actions never change another tenant's rows

1. OBJECTIVE
Close audit finding PA-F-27 (S1). Specify that deactivating a member revokes only that member's
sessions in the deactivating organization. State the general rule that an action taken in one
tenant never changes another tenant's rows, even through a global user. Add the isolation test that
proves it, so that CX-1.07 can be implemented without a cross-tenant side effect.

2. BUSINESS CONTEXT
Users are global (OD-13, recommendation (a)) and can hold memberships in several organizations.
Since CX-A.R01, an existing user accepting a second organization's invitation is an SDE-1 path.
Each refresh token belongs to one organization's session (07 refresh_tokens.organization_id,
"Tenant of the session"). But deactivation is specified as revoking every refresh token of the user:
- 02 C30 business rule 5: "Deactivating a user revokes all their refresh tokens".
- 06 identity: `revokeUserSessions(userId, tx)`, which takes no organization.
- 07: `idx_refresh_tokens_user_id_active (user_id)` "logout-all and deactivation".
- 08 and OpenAPI: "Revokes the user's refresh tokens" / "the member's refresh tokens are revoked".
Built as written, an ORG_ADMIN of tenant A who deactivates a shared user ends that user's tenant-B
sessions, writing tenant B's rows with no tenant-B audit event. The isolation suite only tests
tenant B acting on tenant A's ids, so it would not catch this. Tenant-isolation gaps are at least S1
under the audit rules.

3. PREREQUISITES
docs/evidence/phase-a/audit-report.md (round 3) exists with PA-F-27 open. CX-A.R05 has been applied
(authorization.md rules 7 and 8 exist). Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (PA-F-27; also PA-F-26 and PA-F-29 for context);
- docs/architecture/multi-tenancy.md;
- docs/architecture/authentication.md ("Logout and logout-all", "Tokens", "Rules for every
  authentication response");
- docs/architecture/authorization.md ("Granting system roles (SDE-1)");
- docs/architecture/06-domain-model.md (module catalogue rows identity and organizations);
- docs/architecture/07-database-architecture.md (refresh_tokens, memberships, users, audit_events);
- docs/product/02-feature-specification.md (C30);
- docs/product/04-requirements.md (FR-IAM-06, FR-ORG-01, FR-ORG-05, NFR-SEC-01);
- docs/architecture/08-api-architecture.md ("Endpoint catalogue": POST /users/{id}/deactivate,
  POST /auth/logout-all);
- docs/api/openapi.v1.json: POST /users/{id}/deactivate and POST /auth/logout-all;
- docs/architecture/13-testing-strategy.md ("Mandatory suites": "Tenant isolation suite",
  "Role negative tests");
- docs/security/threat-model.md (T-21, T-26, T-37).
Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote the current text of every place listed in section 2. Quote the isolation suite's
"Side effects" step. State in one line each:
(a) which refresh tokens a deactivation revokes as written;
(b) which global user state (users row) any tenant action can change today, for example
    failed_login_count and locked_until through invitation acceptance (FR-IAM-04);
(c) whether logout-all is a user action that may cross organizations. It is the user acting on
    themselves, which is a different case from deactivation.

6. FILES AND MODULES EXPECTED TO CHANGE
Change only these, and only under the headings named:
- docs/architecture/multi-tenancy.md: a new short rule under "Model" or "Four isolation layers"
  (cross-tenant side effects through global users), and one new step in "Isolation test suite".
- docs/product/02-feature-specification.md: C30 business rule 5 and, if needed, one C30 acceptance
  outline line.
- docs/architecture/06-domain-model.md: the identity row (the session-revocation function) and the
  organizations row (`deactivateMember`) of the module catalogue.
- docs/architecture/07-database-architecture.md: refresh_tokens "Indexes" (the index used by
  deactivation) and its description text.
- docs/architecture/08-api-architecture.md: the Notes cell of POST /users/{id}/deactivate.
- docs/api/openapi.v1.json: the description of POST /users/{id}/deactivate only.
- docs/architecture/authorization.md: one sentence under rule 7 or rule 8, only if needed to say
  where the revocation scope is defined.
- docs/architecture/13-testing-strategy.md: the "Tenant isolation suite" row, and the
  "Role negative tests" row only if needed.
- docs/security/threat-model.md: T-26 or T-37 (one sentence on the cross-tenant session case),
  or a new row T-38 if neither fits. Give the reason for your choice.
- docs/ENGINEERING_STATUS.md: one prompt-log row; set the PA-F-27 Decision to
  "Fixed, pending re-audit (CX-A.R07)".
Do not edit the blueprint, the ADRs or any other document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Scope of revocation on deactivation. Deactivating a membership in organization O revokes only
the refresh tokens with organization_id = O and user_id = the member. Use revoked_reason
USER_DEACTIVATED. The user's sessions in other organizations, and the users row, are unchanged.
Access tokens already issued for O stop working at the next request, through tenantContext
("Deactivated membership: 401"). Say so explicitly.
7.2 Function contract. In 06, rename or extend the identity function so that the organization is a
required argument. For example: `revokeMembershipSessions(organizationId, userId, reason, tx)`.
State that the function revoking all of a user's sessions is used only by logout-all, which is the
user acting on themselves. If you keep two functions, name both.
7.3 Index. Replace or supplement `idx_refresh_tokens_user_id_active (user_id)` so that deactivation
has an index on (organization_id, user_id) WHERE revoked_at IS NULL. Keep the user-only index for
logout-all if it is still needed. Follow the 07 naming convention.
7.4 General rule. Add to multi-tenancy.md: an action authorized in one organization never inserts,
updates or deletes rows that belong to another organization, including rows reached through a global
user. List the global user state that tenant-scoped actions may change by design, with the
requirement that allows each. At minimum: users.failed_login_count, first_failed_login_at and
locked_until, through invitation acceptance (FR-IAM-04). Do not add new exceptions; report any you
find instead.
7.5 Audit. Deactivation writes its `user.deactivated` audit event in organization O's chain only,
which is now consistent because only O's rows change.
7.6 Keep every permission, role, error code and endpoint unchanged.

8. ARCHITECTURE CONSTRAINTS
- Keep JavaScript-only, the modular monolith, the 16 error codes and the permission catalogue.
- Do not change OD statuses. Do not decide OD-13; the rule must hold under its recommended option.
- The identity module owns refresh_tokens; organizations calls it through the public function.

9. DATABASE MODIFICATIONS
Documentation only: the index named in 7.3. No new table or column. If you find one is needed, stop
and report it.

10. API MODIFICATIONS
The OpenAPI description of POST /users/{id}/deactivate only. No new paths, schemas or responses.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
- No tenant-scoped action may change another tenant's rows.
- Treat any further cross-tenant side effect you find (for example in suspension, invitation
  acceptance or audit writing) as a finding to report, not a change to make silently.

14. ERROR-HANDLING REQUIREMENTS
No new error behaviour. Deactivation keeps its current outcomes: 403 (grant table), 404 (another
tenant's member), 422 (self, last owner).

15. TESTING REQUIREMENTS
Add to the "Tenant isolation suite" row, with NFR-SEC-01 and FR-ORG-01 in the titles, a case with
this fixture: a user with active memberships and live sessions in tenants A and B.
- An ORG_OWNER of A deactivates the user in A.
- The user's A refresh token then returns 401, and the A access token returns 401 at the next
  request.
- The user's B refresh token still refreshes.
- B's refresh_tokens rows and B's audit events are unchanged (checksum before and after).

16. PERFORMANCE CONSIDERATIONS
None beyond the index in 7.3.

17. DOCUMENTATION REQUIREMENTS
- Plain English, rules as numbered lists or tables, no claims of implementation.
- Mark changes "(added CX-A.R07)" or "(changed CX-A.R07)".
- `node scripts/docs/check-docs.js` must exit 0.

18. ACCEPTANCE CRITERIA
- AC-1 02 C30, 06, 07, 08 and OpenAPI all say that deactivation revokes only the deactivating
  organization's sessions of that user; none says "all their refresh tokens".
- AC-2 06 names a session-revocation function with a required organization argument for
  deactivation.
- AC-3 07 lists an index serving the per-organization revocation.
- AC-4 multi-tenancy.md states the no-cross-tenant-write rule and lists the allowed global user
  state changes with their requirement IDs.
- AC-5 13 "Tenant isolation suite" names the two-tenant deactivation case from section 15.
- AC-6 The CX-A.07 checks 7.2a (IDs), 7.2c (permissions; OpenAPI against 08 including FR IDs),
  7.2d (tables) and 7.2f (error codes) re-run clean. The probe
  `grep -n "revokes all their refresh tokens" docs/product/02-feature-specification.md` finds
  nothing.
- AC-7 The checker exits 0 and openapi.v1.json parses.
- AC-8 git status shows changes only in the files listed in section 6.

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
grep -n "revokes all their refresh tokens" docs/product/02-feature-specification.md || echo "none"
grep -nE "revoke[A-Za-z]*Sessions\(" docs/architecture/06-domain-model.md
grep -nE "idx_refresh_tokens_[a-z_]*" docs/architecture/07-database-architecture.md
grep -niE "another (tenant|organization)'s rows|global user" docs/architecture/multi-tenancy.md
node -e 'const o=require("./docs/api/openapi.v1.json");console.log(o.paths["/users/{id}/deactivate"].post.description)'
grep -nE "^\| POST \| /users/\{id\}/deactivate" docs/architecture/08-api-architecture.md
grep -n "Tenant isolation suite" docs/architecture/13-testing-strategy.md
git status --short

20. EXPECTED EVIDENCE
Checker output; the before and after text of every changed line; the new multi-tenancy rule; the 13
row; git status.

21. OUT OF SCOPE
Reactivation of memberships (PA-F-29, CX-A.R08), the self-action order (PA-F-26, CX-A.R08), OD-13's
decision, logout-all semantics beyond naming its function, implementation code and every other
finding.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07 round 3. Run before CX-A.R08. Followed by a new CX-A.07 run in a new session.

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
PROMPT ID: CX-A.R08
ENGINEERING LEVEL: Phase A remediation
TITLE: Self-action check order, reactivation of deactivated members and MFA at invitation acceptance

1. OBJECTIVE
Close audit findings PA-F-26 (S2), PA-F-29 (S2) and PA-F-28 (S2), so that CX-1.07 can write its role
tests without choosing between two documented outcomes, an accidental deactivation is recoverable
or explicitly final, and the SDE-2 MFA rules leave no session without MFA. These are recommended,
not gate-blocking.

2. BUSINESS CONTEXT
- PA-F-26: an ORG_ADMIN changing its own role, or deactivating itself, gets 422 under rules 4 and 8,
  FR-IAM-12 and the 13 "Self actions" test. Under rule 7 it gets 403, because ORG_ADMIN's row says
  No for ORG_ADMIN. No order of checks is stated.
- PA-F-29: authentication.md says "Reactivating a deactivated member is a separate admin action",
  but nothing defines it. A re-invitation of that email is accepted (409 applies only to an active
  member), then acceptance always returns 409 because the deactivated membership exists.
- PA-F-28 (SDE-2): MFA at acceptance covers only existing users. A new user invited to an
  MFA-mandatory role gets "201 with a session", against FR-IAM-09. It is not said whether the
  invited role counts as "holds an MFA-mandatory role". mfa_challenges has no column for the pending
  invitation. OpenAPI names a 200 response it does not declare.

3. PREREQUISITES
CX-A.R07 has been run. docs/evidence/phase-a/audit-report.md (round 3) lists PA-F-26, PA-F-28 and
PA-F-29 open. Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (PA-F-26, PA-F-28, PA-F-29);
- docs/architecture/authorization.md;
- docs/architecture/authentication.md;
- docs/product/04-requirements.md (FR-IAM-05, FR-IAM-06, FR-IAM-09, FR-IAM-11, FR-IAM-12, FR-ORG-05);
- docs/product/03-roles-and-workflows.md (permission matrix, J1, "SDE-1 screens and routes");
- docs/architecture/06-domain-model.md (organizations row);
- docs/architecture/07-database-architecture.md (memberships, invitations, "Later-level tables"
  rows mfa_challenges and user_mfa_factors);
- docs/architecture/08-api-architecture.md ("Endpoint catalogue");
- docs/api/openapi.v1.json: POST /auth/invitations, POST /auth/invitations/accept, POST /users,
  PATCH /users/{id}/role, POST /users/{id}/deactivate;
- docs/product/02-feature-specification.md (C01, C30, "Audit event catalogue (proposed)");
- docs/architecture/13-testing-strategy.md ("Role negative tests");
- docs/security/threat-model.md (T-37);
- docs/decisions/open-decisions.md (OD-11, OD-14, OD-15).
Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote authorization.md rules 4, 7 and 8, the FR-IAM-12 acceptance criterion, the 13 "Self actions"
sentence, the authentication.md "Membership already exists" row and "MFA at acceptance" block, and
the 07 mfa_challenges row. State in one line each what is ambiguous or missing.

6. FILES AND MODULES EXPECTED TO CHANGE
Change only these, and only under the headings named:
- docs/architecture/authorization.md: "Granting system roles (SDE-1)" (check order; reactivation
  rule if specified).
- docs/product/04-requirements.md: FR-IAM-12 acceptance criterion (check order); FR-IAM-05 or a new
  FR ID only if reactivation is specified as a requirement (then add "IDs added by CX-A.R08");
  a "Changes by CX-A.R08" list.
- docs/architecture/authentication.md: "Acceptance rules" row "Membership already exists",
  "MFA at acceptance (SDE-2...)", and the "New user" row if needed.
- docs/architecture/06-domain-model.md: the organizations row (a reactivation function, if any).
- docs/architecture/07-database-architecture.md: the mfa_challenges summary row only.
- docs/architecture/08-api-architecture.md: "Endpoint catalogue" (a reactivation row if specified;
  Notes of POST /auth/invitations if the 409 rule changes).
- docs/api/openapi.v1.json: descriptions of POST /auth/invitations, POST /auth/invitations/accept,
  PATCH /users/{id}/role and POST /users/{id}/deactivate. A new SDE-1 path only if reactivation is
  specified at SDE-1.
- docs/product/02-feature-specification.md: the audit event catalogue (a reactivation event, if
  specified).
- docs/product/03-roles-and-workflows.md: J1 failure paths and the users screen row, only if they
  must change.
- docs/architecture/13-testing-strategy.md: "Role negative tests".
- docs/security/threat-model.md: T-37, only if the residual risk changes.
- docs/ENGINEERING_STATUS.md: one prompt-log row; set the Decision of each finding to
  "Fixed, pending re-audit (CX-A.R08)".
Do not edit the blueprint, the ADRs or any other document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Check order (PA-F-26). State the order in which the service checks a role change or a
deactivation. Recommended: (1) target in another tenant: 404; (2) target is the actor: 422;
(3) grant table for the current and new role: 403; (4) last active ORG_OWNER: 422. With this order
an ORG_ADMIN acting on itself gets 422, which matches FR-IAM-12 and 13. If you choose another
order, give the reason, and update FR-IAM-12 and 13 to match.
7.2 Reactivation (PA-F-29). Choose one option and write down why:
(a) Specify reactivation: route (for example POST /users/{id}/reactivate), permission users:manage,
    the grant-table rule for the member's current role, If-Match, role_version bump, an audit event
    name, and its level.
(b) State that deactivation is final at SDE-1. POST /auth/invitations and POST /users return
    409 CONFLICT at invitation time for an email whose membership in this organization is
    deactivated, and nothing is created. Reactivation is then planned for a named later level.
Recommended: (b) at SDE-1, because it adds no route. Either way, remove the dangling
"separate admin action" sentence or point it to the new rule.
7.3 MFA at acceptance (PA-F-28, SDE-2). Say that the role being accepted counts as "holds an
MFA-mandatory role". State that a new user accepting an invitation to an MFA-mandatory role gets no
session until enrolment and a verified TOTP code. Choose and state the flow: for example,
201 { mfaEnrollmentRequired, mfaToken }, then POST /auth/mfa/enroll and /verify with that token.
Add an invitation reference column to the mfa_challenges summary row in 07 (SDE-2). In OpenAPI,
either remove the SDE-2 response sentence from the SDE-1 description and keep it in authentication.md,
or note that the 200 response is added at SDE-2. Do not add an SDE-2 response schema now.
7.4 Keep the role list, the permission catalogue and the error codes unchanged.

8. ARCHITECTURE CONSTRAINTS
- Keep JavaScript-only, the modular monolith, the 16 error codes and the permission catalogue.
- Do not change OD statuses. OD-11 stays open; describe the rule for whichever role set it decides.
- Checks run in the service layer, after authorize().

9. DATABASE MODIFICATIONS
At most one column in the SDE-2 mfa_challenges summary row (7.3). Under option 7.2(a), no new table
(memberships.status already has ACTIVE and DEACTIVATED). Anything more: stop and report.

10. API MODIFICATIONS
Descriptions as listed in section 6. A new path only under option 7.2(a), with its 08 row and its
x-credx-permission, x-credx-requirements and x-credx-level.

11. FRONTEND MODIFICATIONS
The users screen row in 03, only if a reactivate action is added.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
- No path may issue a session to a user who must use MFA without a verified TOTP code (from SDE-2).
- Reactivation, if specified, follows the grant table for the member's current role. An ORG_ADMIN
  can never reactivate an ORG_OWNER, ORG_ADMIN or RISK_MANAGER.
- A failed check writes nothing.

14. ERROR-HANDLING REQUIREMENTS
Use only the 16 codes in 08: 404 NOT_FOUND (other tenant), 422 BUSINESS_RULE_VIOLATION (self, last
owner), 403 FORBIDDEN (grant table), 409 CONFLICT (deactivated membership under 7.2(b)), 412 and
409 VERSION_MISMATCH (If-Match).

15. TESTING REQUIREMENTS
Extend "Role negative tests", with FR-IAM-12 in the titles:
- ORG_ADMIN changing its own role: 422 (or the outcome chosen in 7.1);
- ORG_ADMIN deactivating itself: 422 (or the outcome chosen in 7.1);
- under 7.2(b): inviting the email of a deactivated member returns 409 and creates nothing;
- under 7.2(a): reactivation by ORG_OWNER succeeds, and by ORG_ADMIN of an ORG_OWNER returns 403.
For PA-F-28, add an SDE-2 row or line: a new user accepting an ORG_ADMIN invitation receives no
access token before enrolment and a verified code (FR-IAM-09).

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
- Plain English, rules as numbered lists or tables, no claims of implementation.
- Mark changes "(added CX-A.R08)" or "(changed CX-A.R08)".
- `node scripts/docs/check-docs.js` must exit 0.

18. ACCEPTANCE CRITERIA
- AC-1 authorization.md states the check order, and FR-IAM-12 and 13 give the same outcome for an
  ORG_ADMIN acting on itself.
- AC-2 Reactivation is either fully specified (7.2(a)) or explicitly final at SDE-1 with a 409 at
  invitation time (7.2(b)). The "separate admin action" sentence no longer dangles.
- AC-3 authentication.md covers new users invited to MFA-mandatory roles, and says that the invited
  role counts. 07 mfa_challenges names the pending invitation.
- AC-4 No OpenAPI operation description names a status code that its responses do not declare.
  This is the CX-A.07 7.2f description check.
- AC-5 The CX-A.07 checks 7.2a, 7.2c (including OpenAPI against 08) and 7.2f re-run clean.
- AC-6 The checker exits 0 and openapi.v1.json parses.
- AC-7 git status shows changes only in the files listed in section 6.

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
grep -nE "order|first|before" docs/architecture/authorization.md
grep -n "FR-IAM-12 |" docs/product/04-requirements.md
grep -niE "reactivat" docs/architecture docs/product docs/api
grep -nE "MFA at acceptance|New user" docs/architecture/authentication.md
grep -nE "^\| mfa_challenges" docs/architecture/07-database-architecture.md
node -e 'const o=require("./docs/api/openapi.v1.json");let n=0;for(const [p,v] of Object.entries(o.paths))for(const [m,op] of Object.entries(v)){if(!op.responses)continue;for(const c of new Set(((op.description||"").match(/\b[1-5][0-9][0-9]\b/g)||[])))if(!op.responses[c]){n++;console.log(m,p,"names",c)}}console.log("mismatches",n)'
grep -oE "^\| (N?FR)-[A-Z]+-[0-9]{2} " docs/product/04-requirements.md | sort | uniq -d
git status --short

20. EXPECTED EVIDENCE
Checker output; the before and after text of the changed rules, rows and descriptions; the option
chosen in 7.2 with its reason; git status.

21. OUT OF SCOPE
PA-F-27 (CX-A.R07), PA-F-24 (owner decision), OD-11 and OD-14 decisions, custom roles, the S3
findings and AP-01, and implementation code.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07 round 3 and on CX-A.R07 having run. Followed by a new CX-A.07 run in a new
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
