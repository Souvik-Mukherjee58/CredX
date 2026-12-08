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

