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
