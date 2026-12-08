# Phase A remediation prompts

These prompts come from the [Phase A audit](audit-report.md) (CX-A.07, verdict FAIL).

| Prompt | Findings | Severity | Required before the re-audit |
|---|---|---|---|
| CX-A.R01 | PA-F-01, PA-F-02 | S1 | Yes |
| CX-A.R02 | PA-F-03 | S1 | Yes |
| CX-A.R03 | PA-F-06, PA-F-07, PA-F-08, PA-F-09, PA-F-10, PA-F-11 | S2 | Recommended before SDE-1 |
| CX-A.R04 | PA-F-04, PA-F-05, PA-F-13 | S2 | Recommended before SDE-1 |

**How to run them:**
- **Order:** run them in this order, each in its own Claude Code session.
- **No overlap:** each prompt changes only the files and headings it names. R01 and R03 both touch authentication-related text, but in different sections.
- **Re-audit:** after the last one, run CX-A.07 again in a new session.

---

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

---

PROMPT ID: CX-A.R02
ENGINEERING LEVEL: Phase A remediation
TITLE: Contract-test validator level and its decision point

1. OBJECTIVE
Close audit finding PA-F-03 (S1). Make the testing strategy, the dependency register, the open decisions and the roadmap agree on when a JSON Schema validator is available. That way, CX-1.13 knows how SDE-1 OpenAPI contract tests run.

2. BUSINESS CONTEXT
- **What the documents require:** every gate needs schema tests on every endpoint's response, and 13 starts OpenAPI contract tests at SDE-1.
- **What is registered:** the only validator, ajv, is Proposed (OD-17) and planned for SDE-2.
- **Effect:** an SDE-1 prompt would have to guess whether it may install ajv.

3. PREREQUISITES
CX-A.R01 completed. Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read:
- docs/evidence/phase-a/audit-report.md (PA-F-03);
- docs/architecture/13-testing-strategy.md;
- docs/architecture/dependency-register.md;
- docs/decisions/open-decisions.md (OD-17);
- docs/roadmap/14-engineering-roadmap.md;
- docs/roadmap/engineering-gates.md.

Run the checker first.

5. EXISTING FUNCTIONALITY ASSESSMENT
Quote the 13 "Contract" row, the dependency-register ajv row, the OD-17 row and the engineering-gates "API contracts" row.

6. FILES AND MODULES EXPECTED TO CHANGE
- docs/architecture/dependency-register.md: the ajv row (Level column and justification).
- docs/decisions/open-decisions.md: the OD-17 row (Options, Recommendation, Affects). The status stays Open.
- docs/architecture/13-testing-strategy.md: the "Contract" row in "Test types".
- docs/roadmap/14-engineering-roadmap.md: a "Decision point: OD-17" paragraph next to the existing OD-03 decision point, plus the CX-1.13 entry in "Phase A documents each SDE-1 prompt must read".
- docs/ENGINEERING_STATUS.md: prompt log row; PA-F-03 marked "Fixed, pending re-audit".

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Set ajv's planned level to SDE-1 (OpenAPI response validation in Jest), still Proposed OD-17.

7.2 In OD-17, split the validator from the other packages if needed, so it can be decided on its own. State that a decision is needed before CX-1.13.

7.3 State the fallback if ajv is declined:
- the SDE-1 contract tests validate responses with the shared Zod response schemas in packages/contracts;
- a script checks that every OpenAPI operation has a matching Zod schema.

Mark the fallback as weaker, because it does not test the OpenAPI document itself.

7.4 In the roadmap, add the OD-17 decision point. Name its effect on CX-1.04 (Vite plugin), CX-1.06 (cookie parsing) and CX-1.13 (validator).

8. ARCHITECTURE CONSTRAINTS
Do not approve any package. Do not change any OD status. JavaScript only.

9. DATABASE MODIFICATIONS
None.

10. API MODIFICATIONS
None.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None. The Python jsonschema row stays SDE-2.

13. SECURITY REQUIREMENTS
None beyond keeping every Proposed item unused until decided.

14. ERROR-HANDLING REQUIREMENTS
Not applicable.

15. TESTING REQUIREMENTS
The 13 Contract row names the SDE-1 test location, `apps/api/tests/contract`, and what it validates under each OD-17 outcome.

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
The checker exits 0. Wording makes clear that nothing is installed or approved.

18. ACCEPTANCE CRITERIA
- AC-1 The dependency register, OD-17 and 13 state the same level (SDE-1) for the Node validator.
- AC-2 The roadmap has an OD-17 decision point naming CX-1.04, CX-1.06 and CX-1.13.
- AC-3 The fallback is written in 13.
- AC-4 No package status changed from Proposed.
- AC-5 The checker exits 0, and git status shows only the files in section 6.

19. VERIFICATION COMMANDS
```
node scripts/docs/check-docs.js; echo "exit=$?"
grep -n "ajv" docs/architecture/dependency-register.md docs/decisions/open-decisions.md docs/architecture/13-testing-strategy.md
grep -n "Decision point: OD-17" docs/roadmap/14-engineering-roadmap.md
git status --short
```

20. EXPECTED EVIDENCE
Checker output, the three aligned rows, the decision-point paragraph, and git status.

21. OUT OF SCOPE
Deciding OD-17; any other finding.

22. DEPENDENCIES ON OTHER PROMPTS
After CX-A.R01. Followed by CX-A.R03 (recommended), or by the CX-A.07 re-audit.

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

---

PROMPT ID: CX-A.R03
ENGINEERING LEVEL: Phase A remediation (recommended)
TITLE: SDE-1 specification gaps: rate-limit order, configuration catalogue, screen inventory, PDF scan limits, DTI cap, log redaction

1. OBJECTIVE
Close audit findings PA-F-06, PA-F-07, PA-F-08, PA-F-09, PA-F-10 and PA-F-11 (S2). Each one leaves an SDE-1 prompt to guess a detail.

2. BUSINESS CONTEXT
These gaps do not block SDE-1 outright. Each would otherwise be decided inside an implementation prompt, where it is harder to review. Fixing them now keeps CX-1.02, 1.03, 1.04, 1.08, 1.09, 1.11 and 1.12 mechanical.

3. PREREQUISITES
CX-A.R01 and CX-A.R02 completed. Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read:
- docs/evidence/phase-a/audit-report.md (the six findings);
- docs/architecture/08-api-architecture.md;
- docs/architecture/12-deployment-architecture.md;
- docs/architecture/11-security-architecture.md;
- docs/architecture/financial-data-architecture.md;
- docs/security/privacy-and-consent.md;
- docs/architecture/multi-tenancy.md;
- docs/product/03-roles-and-workflows.md;
- docs/api/openapi.v1.json;
- the blueprint sections 5, 8 and 11.

Run the checker first.

5. EXISTING FUNCTIONALITY ASSESSMENT
For each finding, quote the current text it refers to.

6. FILES AND MODULES EXPECTED TO CHANGE
- docs/architecture/08-api-architecture.md: "Middleware pipeline" and "Rate limits" (PA-F-06).
- docs/architecture/12-deployment-architecture.md: a new heading "Configuration catalogue" (PA-F-07).
- docs/product/03-roles-and-workflows.md: a new heading "SDE-1 screens and routes" after "Journeys" (PA-F-08). It may instead be a new file docs/product/05-ui-screens.md, which must then be indexed in docs/README.md and docs/product/README.md.
- docs/architecture/11-security-architecture.md: "Upload controls" item 3 (PA-F-09).
- docs/architecture/financial-data-architecture.md: "Ratios" (PA-F-10), plus a fourth golden case if the cap is exercised.
- docs/api/openapi.v1.json: `DtiResult` description (PA-F-10).
- docs/security/privacy-and-consent.md: "Logging redaction" (PA-F-11).
- docs/ENGINEERING_STATUS.md: prompt log row; mark the six findings "Fixed, pending re-audit".

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 PA-F-06: split rate limiting into two steps.
- **Before authentication:** an IP-keyed limiter for public auth routes.
- **After authentication:** a user-keyed limiter, placed after `authenticate`.
- Update the pipeline table numbering and the Rate limits table. Note that this refines blueprint section 8.

7.2 PA-F-07: add a configuration table with columns Variable | Required | Secret | Example (fake) | Used by | Level. Cover at least:
- the Postgres, Mongo and Redis connection settings;
- the JWT signing key and issuer;
- the field-encryption master key and its key id;
- the blind-index master key;
- CORS allowed origins;
- the cookie name and secure flag;
- log level;
- NODE_ENV;
- the web API base path.

Secrets carry no real-looking values.

7.3 PA-F-08: list every SDE-1 screen with its route, the permission or session needed, the API endpoints it calls, and the gate journey step it serves. Screens:
- register;
- login (with organization choice, OD-13);
- accept invitation;
- dashboard;
- organization settings;
- users and invitations;
- borrowers (list, search, detail, create, edit);
- loan products;
- applications (list, detail with history and allowed actions, create, edit);
- documents (upload, list, download);
- EMI and DTI calculators.

List the UI-kit components named in blueprint section 11.

7.4 PA-F-09: state the scan's limits. Compressed object streams can hide names, and the full check happens at SDE-2 parsing. Require normalising `#xx` hex escapes in PDF names before the scan.

7.5 PA-F-10: for the SDE-1 calculator, a ratio of 1000 or more returns 999.9999 with a `capped: true` flag (add it to DtiResult as an optional boolean). If you judge that a 422 is better, record the choice and the reason. Add a golden case.

7.6 PA-F-11:
- State that pino-http never logs request or response bodies.
- Add redaction paths for fullName and dateOfBirth (body and nested).
- Extend the redaction test to assert that the fake borrower name never appears in logs.

8. ARCHITECTURE CONSTRAINTS
- No new dependency, error code or permission.
- JavaScript only.
- Keep every existing ID.

9. DATABASE MODIFICATIONS
None.

10. API MODIFICATIONS
The OpenAPI `DtiResult` gains an optional `capped` boolean (PA-F-10) and nothing else. The file must still parse, and the 08 SDE-1 catalogue must still match OpenAPI.

11. FRONTEND MODIFICATIONS
Documentation only (the screen inventory).

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
- Configuration examples are fake.
- No secret is ever placed in a `VITE_` variable.
- The redaction test covers PAN, phone, name, date of birth, password and tokens.

14. ERROR-HANDLING REQUIREMENTS
Every new rule names its HTTP status and error code from 08.

15. TESTING REQUIREMENTS
Name the SDE-1 tests the fixes imply:
- rate-limit order (429 keyed by user after authentication);
- config fail-fast for each required secret;
- the DTI cap golden case;
- name redaction.

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
The checker exits 0. Index any new file.

18. ACCEPTANCE CRITERIA
- AC-1 08 places the user-keyed limiter after `authenticate`.
- AC-2 12 has a configuration catalogue covering the variables in 7.2.
- AC-3 A screen and route inventory covers every SDE-1 gate journey step.
- AC-4 11 states the scan limits and the escape normalisation.
- AC-5 financial-data and DtiResult specify the cap, with a golden case.
- AC-6 privacy-and-consent states that bodies are never logged and lists name and date-of-birth paths.
- AC-7 The OpenAPI file parses, and the 08 to OpenAPI SDE-1 path comparison still matches.
- AC-8 The checker exits 0, and git status shows only the files in section 6.

19. VERIFICATION COMMANDS
```
node scripts/docs/check-docs.js; echo "exit=$?"
grep -n "Configuration catalogue" docs/architecture/12-deployment-architecture.md
grep -rn "SDE-1 screens and routes\|05-ui-screens" docs
grep -n "fullName\|dateOfBirth" docs/security/privacy-and-consent.md
node -e 'console.log(JSON.stringify(require("./docs/api/openapi.v1.json").components.schemas.DtiResult))'
git status --short
```

20. EXPECTED EVIDENCE
Checker output, the new sections quoted, the DtiResult schema, and git status.

21. OUT OF SCOPE
UI design work beyond the inventory; implementation; the other findings.

22. DEPENDENCIES ON OTHER PROMPTS
After CX-A.R02.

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

---

PROMPT ID: CX-A.R04
ENGINEERING LEVEL: Phase A remediation (recommended)
TITLE: Capability traceability and level refinements

1. OBJECTIVE
Close audit findings PA-F-04, PA-F-05 and PA-F-13 (S2). Map every capability to a level in the roadmap, bring the 02 coverage table in line with 04, and record the two level refinements the audit found.

2. BUSINESS CONTEXT
Later gate audits check each capability's level across documents. Today the roadmap has no capability mapping, the 02 table misses 14 FR-to-capability pairs, and two level differences are unrecorded. Each would be reported again at every later audit.

3. PREREQUISITES
CX-A.R01 and CX-A.R02 completed (R03 optional). Run in a new Claude Code session.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read:
- docs/evidence/phase-a/audit-report.md (the three findings);
- docs/product/02-feature-specification.md "Capability coverage";
- docs/product/04-requirements.md;
- docs/roadmap/14-engineering-roadmap.md;
- docs/architecture/06-domain-model.md "Module catalogue";
- docs/architecture/authorization.md "PII unmasking";
- docs/architecture/08-api-architecture.md "Conventions";
- docs/architecture/11-security-architecture.md "Security testing by level".

Run the checker first.

5. EXISTING FUNCTIONALITY ASSESSMENT
Re-run the audit's FR-to-capability comparison: for each FR in 04, check that its 04 capabilities appear in the 02 coverage row and vice versa. Report the differences before editing.

6. FILES AND MODULES EXPECTED TO CHANGE
- docs/product/02-feature-specification.md: the "Capability coverage" table only.
- docs/roadmap/14-engineering-roadmap.md: a new heading "Capabilities by level" after "Level overview".
- docs/product/04-requirements.md: either one new NFR or FR ID for SDE-1 PII masking ("(added CX-A.R04)"), or a note under the NFR-SEC-04 row. Choose one and record why.
- docs/architecture/06-domain-model.md: one note under "Module catalogue" on the reporting module level.
- docs/ENGINEERING_STATUS.md: prompt log row; coverage row for any new ID; findings marked "Fixed, pending re-audit".

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Regenerate the 02 FR IDs column so that it lists exactly the FRs whose 04 Capability column contains that capability. Keep the First level and Full level columns, and correct C21's first level if its earliest FR is SDE-1, or explain why not.

7.2 Add the roadmap table: Capability | Name | First level | Full level | Planned prompt groups (for example CX-1.09, C3). Use the 02 levels. Mark groups beyond SDE-1 as tentative.

7.3 PA-F-13: record that masking and unmasking with pii:read are delivered at SDE-1, ahead of NFR-SEC-04's SDE-2 field-encryption scope. Record that the reporting module starts at SDE-1 because of FR-RPT-01 (basic dashboard), which refines the blueprint module table.

8. ARCHITECTURE CONSTRAINTS
- Never renumber or reuse IDs.
- Do not change blueprint text.
- Do not change capability names.

9. DATABASE MODIFICATIONS
None.

10. API MODIFICATIONS
None.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None.

13. SECURITY REQUIREMENTS
None beyond accurate recording of the PII level.

14. ERROR-HANDLING REQUIREMENTS
Not applicable.

15. TESTING REQUIREMENTS
The comparison script from section 5 must report zero differences after the edit. Include its output.

16. PERFORMANCE CONSIDERATIONS
None.

17. DOCUMENTATION REQUIREMENTS
The checker exits 0.

18. ACCEPTANCE CRITERIA
- AC-1 Zero differences between the 04 Capability column and the 02 coverage table.
- AC-2 The roadmap mentions all 30 capability IDs with a level.
- AC-3 PA-F-13's two refinements are recorded.
- AC-4 The checker exits 0, and git status shows only the files in section 6.

19. VERIFICATION COMMANDS
```
node scripts/docs/check-docs.js; echo "exit=$?"
grep -oE "\bC[0-9]{2}\b" docs/roadmap/14-engineering-roadmap.md | sort -u | wc -l
git status --short
```
Also run the section 5 comparison script again, as a `node -e` one-liner, and include its output.

20. EXPECTED EVIDENCE
The comparison output before and after, the roadmap table, the checker output and git status.

21. OUT OF SCOPE
The other findings; any level change beyond recording.

22. DEPENDENCIES ON OTHER PROMPTS
After CX-A.R02. Followed by the CX-A.07 re-audit in a new session.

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
