# Phase A remediation prompts (CX-A.07, round 4)

These prompts come from the round-4 audit in [audit-report.md](audit-report.md). Round 4 has **no open S0 or S1 finding**, so no prompt here is required for the Phase A gate. Both prompts below are recommended S2 fixes.
- **Round-1 prompts** CX-A.R01 to CX-A.R04 are in [remediation-prompts-round-1.md](remediation-prompts-round-1.md).
- **Round-2 prompts** CX-A.R05 and CX-A.R06 are in [remediation-prompts-round-2.md](remediation-prompts-round-2.md).
- **Round-3 prompts** CX-A.R07 and CX-A.R08 are in [remediation-prompts-round-3.md](remediation-prompts-round-3.md). CX-A.R07 was run (commit `d06cc1a`) and closed PA-F-27. CX-A.R08 was not run; it is carried forward below unchanged.

| Prompt | Findings | Severity | Status |
|---|---|---|---|
| CX-A.R08 | PA-F-26, PA-F-29, PA-F-28 | S2, S2, S2 | Recommended before CX-1.07 (PA-F-28 is for SDE-2). Text unchanged from round 3 |
| CX-A.R09 | PA-F-33, PA-F-34 | S2, S2 | Recommended before SDE-2 (new in round 4) |

**How to run them:**
- **PA-F-24** needs a decision from the product owner, not a prompt; see the audit report "Open decisions". The S3 findings (including the new PA-F-32) and AP-01 are tracked as debt.
- **CX-A.R08, section 3:** its prerequisite "CX-A.R07 has been run" is now met. Read its references to "round 3" as the round-3 report, archived in [audit-report-round-3.md](audit-report-round-3.md); PA-F-26, PA-F-28 and PA-F-29 are still open with the same text in the round-4 report.
- **Order:** CX-A.R08 and CX-A.R09 both edit 08 and the OpenAPI descriptions only lightly and in different rows; either order works. Run CX-A.R08 first if CX-1.07 is next.
- **Sessions:** run each prompt in a new Claude Code session.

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

---

```text
PROMPT ID: CX-A.R09
ENGINEERING LEVEL: Phase A remediation
TITLE: Platform tenant-management routes, and user-level session revocation under row-level security

1. OBJECTIVE
Close audit findings PA-F-33 (S2) and PA-F-34 (S2), so that the SDE-2 suspension and offboarding
work (FR-ORG-03) has API routes for its platform permissions, and so that logout-all and password
reset still revoke a user's sessions in every organization once row-level security is on. These
are recommended before SDE-2, not gate-blocking.

2. BUSINESS CONTEXT
- PA-F-33: authorization.md defines four platform permissions (platform-tenants:read,
  platform-tenants:manage, platform-break-glass:request, platform-break-glass:approve). No row of the
  08 "Endpoint catalogue" uses them, at any level. FR-ORG-03 (suspend or offboard, SDE-2) and
  FR-ORG-04 and FR-ORG-06 (platform admins and break-glass, Staff) therefore have no route,
  method, permission or error contract. CX-A.07 check 7.2c requires the permission set in
  authorization.md to equal the set used in 08.
- PA-F-34: CX-A.R07 states in multi-tenancy.md that logout-all (FR-IAM-06) and password reset
  (FR-IAM-10) act on "all their own sessions" in every organization, and 07 gives them the index
  idx_refresh_tokens_user_id_active (user_id). From SDE-2, 07 "Row Level Security plan" puts
  refresh_tokens under the policy organization_id = current_setting('app.org_id'), runs every
  tenant transaction with SET LOCAL app.org_id, and with no tenant set "the policy matches no
  rows". As written, logout-all called with an organization A token revokes only A's rows (the
  user's other sessions silently survive), and a password reset, which has no tenant, revokes
  none. FR-IAM-10 requires "after a reset every earlier refresh token returns 401". Item 6 of the
  RLS plan allows "narrowly scoped SECURITY DEFINER functions reviewed at SDE-2" but lists only
  platform-level jobs.

3. PREREQUISITES
CX-A.07 round 4 has run. docs/evidence/phase-a/audit-report.md lists PA-F-33 and PA-F-34 open.
Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read completely:
- docs/evidence/phase-a/audit-report.md (PA-F-33, PA-F-34);
- docs/architecture/authorization.md ("Platform catalogue", "Platform administration" text);
- docs/architecture/multi-tenancy.md ("Cross-tenant side effects through global users",
  "Tenant lifecycle");
- docs/architecture/07-database-architecture.md (refresh_tokens, "Later-level tables" rows
  platform_admins and break_glass_grants, "Row Level Security plan (SDE-2)");
- docs/architecture/08-api-architecture.md ("Middleware pipeline", "Endpoint catalogue");
- docs/architecture/authentication.md ("Logout and logout-all", password reset section);
- docs/architecture/06-domain-model.md (identity and organizations rows);
- docs/product/04-requirements.md (FR-IAM-06, FR-IAM-10, FR-ORG-03, FR-ORG-04, FR-ORG-06);
- docs/product/02-feature-specification.md (C30);
- docs/architecture/13-testing-strategy.md ("Mandatory suites");
- docs/security/threat-model.md (T-26 and any break-glass threat).
Run `node scripts/docs/check-docs.js` first and record its output.

5. EXISTING FUNCTIONALITY ASSESSMENT
List the four platform permissions and every place each is used. Quote the RLS plan items 2, 5
and 6, the multi-tenancy "User-level actions" bullet and the FR-IAM-10 acceptance criterion. State
in one line each what is missing.

6. FILES AND MODULES EXPECTED TO CHANGE
Change only these, and only under the headings named:
- docs/architecture/08-api-architecture.md: "Endpoint catalogue" (platform rows at SDE-2 and
  Staff).
- docs/architecture/authorization.md: the platform catalogue table's route column, if it has one.
- docs/architecture/07-database-architecture.md: "Row Level Security plan (SDE-2)" item 6 (the
  user-level revocation path).
- docs/architecture/multi-tenancy.md: "Cross-tenant side effects through global users" (how
  user-level actions run under RLS).
- docs/architecture/06-domain-model.md: the identity row (name the revocation path), only if the
  function contracts change.
- docs/architecture/13-testing-strategy.md: one SDE-2 row or sentence for the RLS case.
- docs/ENGINEERING_STATUS.md: one prompt-log row; set the Decision of each finding to
  "Fixed, pending re-audit (CX-A.R09)".
Do not edit the blueprint, the ADRs, openapi.v1.json (it holds SDE-1 operations only) or any other
document.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Platform routes (PA-F-33). Add 08 rows, each with method, path, permission, level, requirement
IDs and notes, for at least: listing tenants (platform-tenants:read), suspending, reactivating and
starting offboarding (platform-tenants:manage, FR-ORG-03, SDE-2), requesting and approving
break-glass access (platform-break-glass:request and :approve, FR-ORG-04 and FR-ORG-06, Staff).
State which authentication the platform routes use (authorization.md says platform admins
authenticate separately) and that tenant tokens get 403 on them. Use only existing error codes.
Keep the level of each FR unchanged; if a route needs a level the FR does not have, record it as a
finding for the owner rather than changing the FR.
7.2 User-level revocation under RLS (PA-F-34). Choose one option and write down why:
(a) A narrowly scoped SECURITY DEFINER function, for example revoke_user_sessions(user_id, reason),
    owned by credx_migrator, that updates only refresh_tokens rows of that user, reviewed at SDE-2
    and named in RLS plan item 6.
(b) The identity service lists the user's active memberships and revokes each organization's rows
    in its own transaction with SET LOCAL app.org_id, and the operation is retried until none
    remain.
Recommended: (a), because it is one statement and one review point. Either way, state that the
user-level index idx_refresh_tokens_user_id_active is used only by this path, and add a test: a user
with sessions in A and B calls logout-all with an A token (and, at SDE-2, completes a password
reset); both sessions then return 401 on refresh, with RLS on.
7.3 Change no permission name, role, error code, table name or requirement ID.

8. ARCHITECTURE CONSTRAINTS
Keep the shared-schema multi-tenancy (ADR-0002), the RLS plan and the CX-A.R07 rule that a tenant
action never changes another tenant's rows. User-level actions stay limited to the user acting on
their own sessions.

9. DATABASE MODIFICATIONS
Documentation only: RLS plan item 6 and, for option (a), the function's name and contract. No
table or column changes.

10. API MODIFICATIONS
Documentation only: new 08 rows at SDE-2 and Staff. No OpenAPI change (SDE-1 only).

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
A SECURITY DEFINER function must take only the user id and reason, must not accept an
organization id or a free-form filter, and must be listed for review. Platform routes must never
grant tenant-data access (FR-ORG-04).

14. ERROR-HANDLING REQUIREMENTS
Use only the 16 existing error codes. If a needed behaviour cannot be expressed with them, record a
finding instead of adding a code.

15. TESTING REQUIREMENTS
Re-run CX-A.07 check 7.2c (permission sets with comm) and show that authorization.md minus 08 is
only applications:create. Show the new test row in 13.

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
Mark each change "(CX-A.R09)". Keep the house style of each file.

18. ACCEPTANCE CRITERIA
AC-1 `comm -23` of the authorization.md permission set and the 08 permission set prints only
     applications:create.
AC-2 Every new 08 row has a permission, a level and at least one requirement ID that exists in 04.
AC-3 07 "Row Level Security plan (SDE-2)" names how logout-all and password reset revoke sessions
     in every organization, and multi-tenancy.md points to it.
AC-4 13 has a test for logout-all across two organizations with RLS on.
AC-5 The checker exits 0; openapi.v1.json is unchanged (`git diff --stat` shows no change to it).

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
grep -oE "^\| [a-z_-]+:[a-z_:*-]+ \|" docs/architecture/authorization.md | tr -d '| ' | sort -u > /tmp/az.txt
grep -E "^\| (GET|POST|PATCH|PUT|DELETE)" docs/architecture/08-api-architecture.md | grep -oE "\b[a-z_-]+:[a-z_-]+\b" | sort -u > /tmp/p08.txt
comm -23 /tmp/az.txt /tmp/p08.txt
grep -n "CX-A.R09" docs/architecture/*.md
git diff --stat
git status --short

20. EXPECTED EVIDENCE
The comm output, the new 08 rows, the RLS plan item, the 13 test row and the checker output, saved
to docs/evidence/phase-a/remediation/CX-A.R09-verification.txt.

21. OUT OF SCOPE
PA-F-24 (owner decision), PA-F-26, PA-F-28 and PA-F-29 (CX-A.R08), the S3 findings and AP-01,
OpenAPI paths beyond SDE-1, and implementation code.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.07 round 4. Independent of CX-A.R08. Followed by a new CX-A.07 run in a new
session if the owner wants the S2 count re-checked.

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
