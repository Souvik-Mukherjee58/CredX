PROMPT ID: CX-A.07
ENGINEERING LEVEL: Phase A gate (audit)
TITLE: Phase A architecture audit, consistency review and gate verdict

1. OBJECTIVE
Independently verify that the Phase A documents are complete, consistent,
free of restricted technologies and fabricated claims, and sufficient for the
SDE-1 prompts. Classify every finding, write remediation prompts for S0 and
S1 findings, and record a PASS or FAIL gate verdict.

2. BUSINESS CONTEXT
Every implementation prompt from SDE-1 onward relies on these documents. An
inconsistency here (two names for one table, a permission used but never
defined, a state that exists in one document and not another) turns into a
bug or a guess later. You are an auditor: assume nothing was done correctly
until you have checked it.

3. PREREQUISITES
CX-A.01 to CX-A.06 report completion in docs/ENGINEERING_STATUS.md. Run this
prompt in a NEW Claude Code session. Do not rely on earlier session reports;
inspect the files.

4. REPOSITORY INSPECTION INSTRUCTIONS
Read every file under docs/ completely, including the blueprint. Run the
checker first and record its output before reading.

5. EXISTING FUNCTIONALITY ASSESSMENT
List every Phase A file with its size and last-modified time, and note any
file the earlier prompts were meant to create that is missing.

6. FILES AND MODULES EXPECTED TO CHANGE
Create only:
- docs/evidence/phase-a/audit-report.md
- docs/evidence/phase-a/traceability-matrix.md
- docs/evidence/phase-a/remediation-prompts.md (only if there are S0 or S1
  findings, or S2 findings you recommend fixing)
- docs/evidence/phase-a/command-output.txt (raw output of every verification
  command)
Update only: docs/ENGINEERING_STATUS.md (open findings table, a gate row for
Phase A, prompt log) and docs/README.md (index).
Do NOT edit any product, architecture, security, roadmap or ADR document.
Fixes happen through remediation prompts.

7. DETAILED IMPLEMENTATION REQUIREMENTS
7.1 Completeness against the master prompt. Check each item below and record:
Item | File and heading | Status (Complete / Partial / Missing) | Notes.
Section 7 deliverables (25): product requirements document; functional
requirements; non-functional requirements; user personas; user journeys;
domain-driven module boundaries; domain model; entity relationship diagrams;
database schema; database ownership map; API architecture; API contracts;
authentication architecture; authorization architecture; multi-tenancy
architecture; financial data architecture; ML architecture; data processing
architecture; event processing architecture; security threat model; testing
strategy; deployment architecture; observability strategy; failure-mode
analysis; architecture decision records.
Phase A deliverables A1 to A14.
Every ADR contains context, decision, alternatives, advantages,
disadvantages, risks and consequences.

7.2 Consistency checks. Each failure is a finding.
a. Requirement IDs: every referenced FR or NFR ID is defined; no ID is
   defined twice; every FR maps to a capability C01-C30 and a module.
b. Capabilities: all 30 appear in the feature specification and in the
   roadmap at a level.
c. Permissions: the set in authorization.md equals the set used in
   08-api-architecture.md, the OpenAPI x-credx-permission values and the 03
   permission matrix. Report the set differences.
d. Tables and collections: every table or collection named in any document
   exists in 07-database-architecture.md with the same name. Report unknown
   names.
e. State machines: the states and actions in 06-domain-model.md match the
   API action endpoints, the OpenAPI ApplicationStatus enum, the feature
   specification and the journeys.
f. Error codes: 08-api-architecture.md, the OpenAPI ErrorResponse
   definitions and the state-machine guard errors use one set of codes.
g. Events and queues: topic names, producers and consumers agree across 05,
   09, 10, ADR-008 and ADR-010; Python never writes to a database in any
   document; every BullMQ queue in data-processing-architecture.md appears in
   observability and failure-mode documents where relevant.
h. Levels: each capability, table, endpoint, queue and topic has the same
   introduction level in every document.
i. Money and dates: no document gives money as a floating-point number or a
   JSON number; dates follow the BusinessDate and UTC instant rules.
j. Open decisions: every Proposed library carries its OD ID; every OD has
   an options list and links to its ADR; no Proposed item is described as
   already in use.
k. Golden examples: recompute the three EMI golden examples independently
   with Python's standard-library decimal module (throwaway script, not saved)
   and compare them with financial-data-architecture.md. Any mismatch is S0.

7.3 Restriction and honesty scans. Each hit not marked as excluded is a
finding.
- Technology restrictions: TypeScript or .ts/.tsx, Next.js, NestJS, Redux,
  LangChain, OpenAI, Anthropic APIs, RAG, LLM, GPT, agents, OpenCV, OCR, image
  models, microservices-first, CQRS, event sourcing, Helm, Terraform, service
  mesh.
- Fabrication: metric values (AUC, KS, Gini, F1, latency or throughput
  presented as measured), compliance claims, live integrations described as
  existing.

7.4 SDE-1 readiness. For each SDE-1 prompt CX-1.01 to CX-1.13, list the
documents and sections it needs (for example CX-1.05 needs the full SDE-1
table specifications; CX-1.06 needs authentication.md and the auth endpoints
in OpenAPI) and confirm each exists and is specific enough to implement
without guessing. Anything vague is a finding with the exact missing detail.

7.5 Traceability matrix (traceability-matrix.md): FR/NFR ID | Capability |
Module | Specified in (file and heading) | Level | Planned verification. One
row per ID.

7.6 Findings: ID (PA-F-01...) | Severity (S0 Critical, S1 High, S2 Medium, S3
Low, as defined in engineering-gates.md) | Area | File and heading | Finding
| Evidence (quote under 20 words, or command output) | Recommended fix.
Classification guide: S0 means a document would lead to a money error, a
tenant leak or a security hole if implemented as written; S1 means a missing
or contradictory deliverable that blocks an SDE-1 prompt; S2 means an
inconsistency that does not block SDE-1; S3 means wording or links.

7.7 Remediation prompts (remediation-prompts.md): one prompt per S0 or S1
finding (grouping related findings is allowed), IDs CX-A.R01 onward, each
using the same 24-section structure as the Phase A prompts, including the
full execution protocol, scoped to the exact files and headings to change,
with acceptance criteria that re-run the failing check.

7.8 Gate verdict in audit-report.md and in ENGINEERING_STATUS.md: PASS only
if there are zero open S0 and S1 findings, the checker exits 0, and every 7.1
item is Complete. Otherwise FAIL, with the list of blocking findings. If
PASS, state that Phase B (SDE-1) prompts may be generated, and list the open
decisions that still need a user decision before particular SDE-1 or SDE-2
prompts.

8. ARCHITECTURE CONSTRAINTS
Audit only. Do not change the architecture, even where you disagree; record
your disagreement as a finding with its reasoning.

9. DATABASE MODIFICATIONS
None.

10. API MODIFICATIONS
None.

11. FRONTEND MODIFICATIONS
None.

12. PYTHON/ML MODIFICATIONS
None, apart from the throwaway golden-example check (not saved).

13. SECURITY REQUIREMENTS
Treat any tenant-isolation or authorization gap as at least S1. Confirm no
real-looking personal data appears in examples.

14. ERROR-HANDLING REQUIREMENTS
If a check cannot be run (for example, a file is missing), record it as a
finding. Never mark it passed.

15. TESTING REQUIREMENTS
Every consistency check in 7.2 is done with a command or script whose output
is saved in command-output.txt. Prefer grep, comm and node -e one-liners; use
no packages.

16. PERFORMANCE CONSIDERATIONS
Confirm that each NFR-PERF target is labelled "target", with a measurement
method and level. A measured value appearing anywhere is a finding.

17. DOCUMENTATION REQUIREMENTS
The audit report has: Summary and verdict; Scope and method; Completeness
table; Consistency results; Restriction and honesty scans; SDE-1 readiness;
Findings by severity; Open decisions; Next steps.

18. ACCEPTANCE CRITERIA
AC-1 audit-report.md contains every section in 17, and the verdict follows
     the rule in 7.8.
AC-2 Every check in 7.1 to 7.4 has a recorded result backed by command
     output.
AC-3 The traceability matrix has one row per FR and NFR ID.
AC-4 Every S0 and S1 finding has a remediation prompt.
AC-5 No product, architecture, security, roadmap or ADR file was modified
     (`git status` shows changes only under docs/evidence/,
     docs/ENGINEERING_STATUS.md and docs/README.md).

19. VERIFICATION COMMANDS
node scripts/docs/check-docs.js; echo "exit=$?"
git status --short
git status --short | grep -vE "docs/evidence/|docs/ENGINEERING_STATUS.md|docs/README.md" || echo "no out-of-scope changes"
grep -cE "^\| PA-F-[0-9]{2}" docs/evidence/phase-a/audit-report.md
grep -oE "(N?FR)-[A-Z]+-[0-9]{2}" docs/product/04-requirements.md | sort -u | wc -l
grep -cE "^\| N?FR-[A-Z]+-[0-9]{2}" docs/evidence/phase-a/traceability-matrix.md

20. EXPECTED EVIDENCE
command-output.txt, the findings count by severity, the requirement-ID count
matching the traceability-matrix row count, and the gate verdict.

21. OUT OF SCOPE
Fixing findings (that is the remediation prompts' job); SDE-1 implementation;
committing.

22. DEPENDENCIES ON OTHER PROMPTS
Depends on CX-A.01 to CX-A.06. After a FAIL, run CX-A.R01 onward and then
this prompt again. After a PASS, the SDE-1 prompts (CX-1.01 onward) are
generated.

23. EXECUTION PROTOCOL (mandatory)
Before changing anything:
1. Run `git rev-parse --abbrev-ref HEAD` and `git status --short`; report
   the branch and any uncommitted changes.
2. Inspect the repository structure to depth 3, excluding .git and
   node_modules.
3. Read existing documentation, starting with
   docs/blueprint/CredX-Phase-A-Blueprint.md, then docs/README.md,
   docs/decisions/open-decisions.md and docs/ENGINEERING_STATUS.md if present.
4. Inspect package manifests (package.json, pyproject.toml) if present.
5. Inspect existing modules and documents relevant to this prompt.
6. List what already exists within this prompt's scope.
7. Identify constraints and dependencies on earlier prompts.
8. Identify what could regress (existing content, links, IDs).
9. Compare the requested scope with what exists.
10. Write a concise audit plan in your reply, then proceed.

While working:
- Write only the files allowed in section 6.
- Never propose TypeScript, .ts or .tsx files, Next.js, NestJS, Redux,
  generative AI, LLMs, RAG, AI agents, LangChain, OpenAI or Anthropic APIs,
  computer vision or OCR in remediation prompts.
- Add no dependencies.
- Invent no facts. Quote evidence; do not paraphrase it into a stronger
  claim.

After working:
1. Run `node scripts/docs/check-docs.js` and include its full output.
2. Run every verification command in section 19 and include the output.
3. Run `git status --short` and list every changed or added file.
4. Report the verdict, findings by severity, remediation prompt IDs and
   evidence for each acceptance criterion.
Never fabricate results. If a command was not run, say "not run" and why.
Never commit, push or merge.

24. FINAL REPORT FORMAT
Verdict (PASS or FAIL), then Findings by severity (counts plus S0/S1 list),
then Remediation prompts, then Verification output, then Acceptance criteria
(PASS/FAIL with evidence), then Open decisions needing the user.
