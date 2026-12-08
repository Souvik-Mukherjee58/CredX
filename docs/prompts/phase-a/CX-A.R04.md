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

