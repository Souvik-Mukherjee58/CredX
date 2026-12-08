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

