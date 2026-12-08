# Phase A audit report (CX-A.07, round 2)

- **Audited tree:** local working tree of `a:\CredX`, branch `autopilot`, HEAD `630dccf` (clean before this audit wrote anything).
- **Date:** 2026-12-09.
- **Round:** 2. The round-1 files are kept as `*-round-1.*` in this folder. Nothing in them was trusted; every round-1 finding was re-checked against the current files.
- **Raw evidence:** [command-output.txt](command-output.txt). Each result below names the section of that file that backs it.
- **Traceability:** [traceability-matrix.md](traceability-matrix.md).
- **Remediation:** [remediation-prompts.md](remediation-prompts.md) (CX-A.R05 required, CX-A.R06 recommended).

## Summary and verdict

**Verdict: FAIL.**

The CX-A.07 rule (section 7.8) allows PASS only with zero open S0 and S1 findings, a checker exit of 0 and every 7.1 item Complete. The checker exits 0, but one S1 finding is open and one 7.1 item is Partial:

| Severity | Finding | Why it blocks |
|---|---|---|
| S1 | PA-F-22 | The new grant table says which role a granter may *give*, but nothing says who may *take a role away* or deactivate a member. Built as written, an ORG_ADMIN can demote or deactivate an ORG_OWNER or another ORG_ADMIN, although it may not grant either role. `POST /users` also creates an invitation with a role and is not covered by the grant rule. This is an authorization gap and blocks CX-1.07. |

**Open findings by severity:**

| S0 | S1 | S2 | S3 | Total open |
|---|---|---|---|---|
| 0 | 1 | 4 | 9 | 14 |

**Round-1 findings:** 21 in round 1. 11 are now closed. 10 are still open, and PA-F-10 is one of them because its fix left a boundary defect. Four new findings were raised (PA-F-22 to PA-F-25).

**What passed:**
- **Checker:** `node scripts/docs/check-docs.js` exits 0, with 0 errors. Its 20 warnings are all in `docs/autopilot/CX-AUTO.md` and `docs/prompts/phase-a/CX-A.07.md`, where restricted terms appear only in lists of what is banned.
- **IDs:** 119 requirement IDs (74 FR, 45 NFR), each defined once. No undefined or malformed ID is referenced anywhere, including in docs/autopilot and docs/prompts.
- **Capabilities:** the 02 coverage table now matches the 04 Capability column exactly (0 differences). The roadmap lists all 30 capabilities, at the same levels as 02.
- **Permissions:** the four permission sources agree. The only gaps are the documented `applications:create` alias (OD-10) and `pii:read`, which is a query flag rather than a route.
- **OpenAPI:**
  - its 36 operations equal the 36 SDE-1 rows in 08;
  - all 434 `$ref`s resolve;
  - every PATCH, DELETE and action requires If-Match;
  - every operation has `x-credx-permission`.
- **Error codes and states:**
  - one set of 16 error codes is used everywhere;
  - the 12 application states in 06 equal the OpenAPI enum.
- **Golden examples:** G1, G2 and G3 recompute exactly to the paisa, and D1 to D3 match.
- **Scans:** the restriction, fabrication, compliance and personal-data scans are clean.

**Independence:** the auditor was a subagent of the building session, which is weaker independence than a new session. engineering-gates.md requires the gate audit to run "in a fresh Claude Code session", so even a PASS from this run would not satisfy the gate rule on its own.

## Scope and method

The auditor was a subagent of the building session, which is weaker independence than a new session.

**Order of work:**
1. **Execution protocol:** branch, status and a depth-3 tree, run before anything else.
2. **Checker:** run before any document was read, with its output recorded (command-output.txt section 0).
3. **Inventory:** the file inventory below.
4. **Consistency checks 7.2a to 7.2j:** two throwaway Node scripts using only the standard library (sections 7.1 to 7.2j).
5. **Golden examples:** recomputed by a throwaway Python script using only the `decimal` module, deleted after the run. Its text is reproduced in section 7.2k.
6. **Scans:** the restriction, honesty, performance-label and personal-data scans used grep (sections 7.3, 16 and 13).
7. **Round-1 re-checks and SDE-1 probes:** sections R1 and 7.4.
8. **Script location:** all scripts sit outside the repository, in the session scratchpad.

**What was read, and its limits:** the prompt asks for every file under docs/ to be read completely. This run did not do that for every file. It is stated here rather than claimed:

| Coverage | Files |
|---|---|
| **Read in full** | 04-requirements; authentication; authorization; 08-api-architecture; 03-roles-and-workflows; multi-tenancy; financial-data-architecture; open-decisions; ENGINEERING_STATUS; the round-1 audit report; CX-A.R01 (prompt structure); the complete diff of every product, architecture, security, roadmap, decision and API file since the round-1 audited commit `58a6098` (686 lines) |
| **Read in large part** | 07-database-architecture (ownership map, conventions, every SDE-1 table, later-level summary, Mongo and Redis); 06-domain-model (module catalogue, LoanApplication machine); 10-event-architecture (topic catalogue, outbox); data-processing-architecture (queue catalogue); privacy-and-consent (encryption, logging); 14-engineering-roadmap; engineering-gates |
| **Checked by script and targeted reads only** | the blueprint; 01; 02 (apart from the coverage table, the audit catalogue and the changed lines); 05; 09; 11, 12 and 13 (apart from the changed sections); observability; failure-mode analysis; the ADRs (section headings checked by script); glossary; openapi.v1.json (parsed by script); docs/autopilot and docs/prompts (checked as data) |

Every document not read in full is unchanged since round 1, except the changed sections that were read.

**Other limits:**
- **Diagrams:** Mermaid diagrams were not rendered (no renderer installed).
- **OpenAPI validation:** OpenAPI was not run through a full 3.1 validator (no packages).
- **AC-5:** shown by `git status` in section 19.

**Existing files (section 5):** sizes and filesystem modification times, excluding docs/evidence, docs/autopilot and docs/prompts.

**Missing files:** none. Every file named in the CX-A.01 to CX-A.06 prompt-log rows exists (command-output.txt section 0).

| File (under docs/ unless stated) | Bytes | Modified |
|---|---|---|
| ENGINEERING_STATUS.md | 16767 | 2026-12-09 04:55 |
| README.md | 7031 | 2026-12-09 01:35 |
| adr/0000-template.md | 1069 | 2026-12-08 01:19 |
| adr/0001 to adr/0012 (12 files) | 1321 to 2289 each | 2026-12-08 02:48 |
| api/openapi.v1.json | 126472 | 2026-12-09 04:54 |
| architecture/05-system-architecture.md | 11653 | 2026-12-08 02:49 |
| architecture/06-domain-model.md | 37849 | 2026-12-09 04:55 |
| architecture/07-database-architecture.md | 53568 | 2026-12-08 02:49 |
| architecture/08-api-architecture.md | 23141 | 2026-12-09 04:54 |
| architecture/09-ml-architecture.md | 23665 | 2026-12-08 02:49 |
| architecture/10-event-architecture.md | 23824 | 2026-12-08 02:49 |
| architecture/11-security-architecture.md | 15019 | 2026-12-09 04:54 |
| architecture/12-deployment-architecture.md | 14367 | 2026-12-09 04:54 |
| architecture/13-testing-strategy.md | 13152 | 2026-12-09 04:52 |
| architecture/README.md | 3831 | 2026-12-08 02:49 |
| architecture/authentication.md | 17149 | 2026-12-09 04:50 |
| architecture/authorization.md | 13940 | 2026-12-09 04:50 |
| architecture/data-processing-architecture.md | 22265 | 2026-12-08 02:49 |
| architecture/dependency-register.md | 10047 | 2026-12-09 04:52 |
| architecture/failure-mode-analysis.md | 8821 | 2026-12-08 02:45 |
| architecture/financial-data-architecture.md | 13971 | 2026-12-09 04:54 |
| architecture/multi-tenancy.md | 7730 | 2026-12-08 02:49 |
| architecture/observability-strategy.md | 6865 | 2026-12-08 02:45 |
| blueprint/CredX-Phase-A-Blueprint.md | 81275 | 2026-12-08 01:16 |
| decisions/open-decisions.md | 9408 | 2026-12-09 04:52 |
| glossary.md | 15373 | 2026-12-08 02:49 |
| model-cards/0000-template.md | 3307 | 2026-12-08 02:06 |
| product/01-prd.md | 13810 | 2026-12-08 02:49 |
| product/02-feature-specification.md | 62445 | 2026-12-09 04:55 |
| product/03-roles-and-workflows.md | 36393 | 2026-12-09 04:54 |
| product/04-requirements.md | 53269 | 2026-12-09 04:55 |
| product/README.md | 1261 | 2026-12-08 01:39 |
| roadmap/14-engineering-roadmap.md | 14020 | 2026-12-09 04:55 |
| roadmap/README.md | 678 | 2026-12-08 02:49 |
| roadmap/engineering-gates.md | 6866 | 2026-12-08 02:47 |
| security/privacy-and-consent.md | 17621 | 2026-12-09 04:54 |
| security/threat-model.md | 15654 | 2026-12-09 04:51 |
| scripts/docs/README.md (repository root) | 3181 | 2026-12-08 01:18 |
| scripts/docs/check-docs.js (repository root) | 8239 | 2026-12-08 01:18 |

## Completeness table

| Item | File and heading | Status | Notes |
|---|---|---|---|
| Product requirements document | product/01-prd.md | Complete | |
| Functional requirements | product/04-requirements.md "Functional requirements" | Complete | 74 FR; FR-IAM-12 added by CX-A.R01 |
| Non-functional requirements | product/04-requirements.md "Non-functional requirements" | Complete | 45 NFR, each with target, measurement method and level |
| User personas | 01 "Personas summary"; 03 "Personas" | Complete | Priya's role still inconsistent (PA-F-19) |
| User journeys | 03 "Journeys" J1 to J9 | Complete | |
| Domain-driven module boundaries | 06 "Module catalogue"; 05 "Module boundaries" | Complete | |
| Domain model | 06 | Complete | |
| Entity relationship diagrams | 07 "Entity relationship diagrams" | Complete | Not rendered |
| Database schema | 07 "SDE-1 table specifications", "Later-level tables (summary)" | Complete | Four later-level stores have no table (PA-F-12) |
| Database ownership map | 07 "Store ownership map" | Complete | |
| API architecture | 08 | Complete | Rate-limit order fixed (PA-F-06 closed) |
| API contracts | api/openapi.v1.json | Complete | SDE-1 operations only, by design |
| Authentication architecture | authentication.md | Complete | Acceptance gaps PA-F-23 (S2) |
| Authorization architecture | authorization.md | **Partial** | No rule for removing or demoting a role, and `POST /users` is outside the grant rule (PA-F-22, S1) |
| Multi-tenancy architecture | multi-tenancy.md | Complete | |
| Financial data architecture | financial-data-architecture.md | Complete | DTI rounding boundary (PA-F-10, S2) |
| ML architecture | 09 | Complete | |
| Data processing architecture | data-processing-architecture.md | Complete | |
| Event processing architecture | 10 | Complete | |
| Security threat model | security/threat-model.md | Complete | 37 threats (T-37 added) |
| Testing strategy | 13 | Complete | Contract-test fallback added (PA-F-03 closed) |
| Deployment architecture | 12 | Complete | Configuration catalogue added (PA-F-07 closed) |
| Observability strategy | observability-strategy.md | Complete | Few queues named (PA-F-18) |
| Failure-mode analysis | failure-mode-analysis.md | Complete | |
| Architecture decision records | adr/0001 to adr/0012 | Complete | All 12 have the seven required sections (section 7.1) |
| A1 to A14 | 01 to 13 and roadmap/14, matched by "(An)" title label | Complete (by label) | All 14 labels found. The A-list itself is still not in the repository (PA-F-21) |
| ADR sections | Context, Decision, Alternatives considered, Advantages, Disadvantages, Risks, Consequences | Complete | 12 of 12 |

## Consistency results

| Check | Result | Evidence (command-output.txt section) | Findings |
|---|---|---|---|
| a. Requirement IDs | Pass | 7.2a: 119 defined, 0 duplicates, 0 undefined references (Phase A docs and docs/autopilot and docs/prompts), 0 blueprint IDs missing, 0 malformed; every FR has a module and C01–C30 capabilities | — |
| a/b. 04 versus 02 coverage | Pass | 7.2a/b: issues=0. The two level notes (C21, C24) are explained in 02 "Coverage notes" | — (PA-F-05 closed) |
| b. Capabilities | Pass | 7.2b: 30 headings in 02; 30 roadmap rows; 0 level mismatches between roadmap and 02 | — (PA-F-04 closed) |
| c. Permissions | Pass | 7.2c: authorization 39 tenant and 4 platform, 03 matrix 39, 08 37, OpenAPI 16; all differences are `applications:create` (OD-10 alias) and `pii:read` (query flag) | — |
| c. OpenAPI against 08 | Pass with a traceability gap | 7.2c/7.2h: 36 = 36 operations, 434 `$ref` resolved, If-Match complete. FR-IAM-12 is listed in OpenAPI but not in the 08 rows | PA-F-25 |
| d. Tables and collections | Pass, with gaps | 7.2d: 53 tables and collections in 07; the only unknown names are columns or words (false positives, noted at the top of command-output.txt). outbox_events columns and index still differ (R1). Four later-level stores have no table | PA-F-12, PA-F-15 |
| e. State machines | Pass | 7.2e: 12 = 12 states; SDE-1 transitions create, submit and withdraw match the two action endpoints; 02 and 03 use no unknown state | — |
| f. Error codes | Pass | 7.2f: 16 = 16 codes; no status/code mismatch anywhere; every 4xx named in an OpenAPI description has a response | — |
| g. Events and queues | Pass, with gaps | 7.2g: every topic and consumer group used is in the 10 catalogue (the `.v2` hit is a versioning example); the only "Python writes" line is a rejected alternative in ADR-0010. Nine of 12 queues are never named in observability or failure-mode documents; loan.booked is still mapped to two topics without a dual-publication statement | PA-F-17, PA-F-18 |
| h. Levels | Pass | 7.2c/7.2h/7.2b: permission levels equal endpoint levels; capability levels agree between 02 and 14; topic and queue levels agree. The NFR-SEC-04 and reporting differences are now recorded (PA-F-13 closed) | — |
| i. Money and dates | Pass with one defect | 7.2i: no money as a JSON number or float; no `"type": "number"` in OpenAPI; dates are `date-time` or BusinessDate. The DTI cap rule leaves ratios in [999.99995, 1000) rounding to "1000.0000" | PA-F-10 |
| j. Open decisions | Partial | 7.2j: every Proposed package has its OD; no proposed tool is described as in use; every OD has options. 15 OD rows still say "ADR: none yet" | PA-F-14 |
| k. Golden examples | Pass | 7.2k: G1 EMI 1721049, interest 11957758, final 1721043; G2 EMI 833333, final 833337; G3 EMI 4463145, interest 1778872, final 4463147, all six G3 rows match; both identities hold for all three. D1 "0.6442", D2 "999.9999" capped, D3 "0.0000" match | — |

## Restriction and honesty scans

| Scan | Result (command-output.txt section) |
|---|---|
| Technology restrictions (all 21 terms plus "generative" and "computer vision") | 7.3: 20 hit lines in Phase A docs. 19 carry an exclusion word. The one remaining line (blueprint line 89) sits under the blueprint's "Out of scope" heading. No finding. The docs/autopilot and docs/prompts hits are the banned-term lists themselves, plus CX-AUTO.md line 115, which names the Claude Code Agent tool used to run audits. That is process text, not a product technology. |
| Metric values presented as measured | 7.3: none. The hits are thresholds (PSI 0.1, 0.25), an adoption margin (macro-F1 at least 3 points), a formula (Gini) and a test fixture (PSI 0.3). |
| Latency or throughput presented as measured | 7.3: none. The one unlabelled hit is a rate limit (10 requests per minute), a configuration value. |
| NFR-PERF labelling (section 16) | 16: all four rows say "Target:", name a measurement method and give a level (SDE-3, SDE-3, SDE-3, Staff). Every other mention of these IDs is a target, a plan or "not measured yet". |
| Compliance claims | 7.3: none. |
| Live integrations described as existing | 7.3: none. |
| Real-looking personal data (section 13) | 13: only the fake PAN ABCDE1234F, the fake phone +91 90000 00000 (and its E.164 form), the fixture name "Asha Example" and `@example.com` addresses. No other email, PAN or Aadhaar-like value. |

## SDE-1 readiness

| Prompt | Needs (file and heading) | Specific enough? | Gaps |
|---|---|---|---|
| CX-1.01 | Blueprint section 11; dependency-register; ADR-0001 | Yes | Boundary lint needs OD-06g decided |
| CX-1.02 | 12 "Docker Compose (local and CI)", "Configuration catalogue"; 07 "Redis keyspace" | Yes | — (PA-F-07 closed) |
| CX-1.03 | 08 "Conventions", "Middleware pipeline", "Response envelope and error model", "Rate limits", "Health endpoints"; financial-data "Money representation", "Rounding policy"; privacy-and-consent "Logging redaction"; 12 "Configuration catalogue" | Yes | — (PA-F-06, PA-F-07, PA-F-11 closed) |
| CX-1.04 | 03 "SDE-1 screens and routes"; 11 "Browser security"; authentication "SPA token handling" | Yes | Needs OD-17 item 2 (Vite React plugin, Tailwind) decided |
| CX-1.05 | 07 "PostgreSQL conventions", "SDE-1 table specifications", "Migration strategy" | Yes | — |
| CX-1.06 | authentication.md flows, "Tokens", "CSRF", "Lockout"; OpenAPI auth paths; 07 users, refresh_tokens, invitations | Yes | OD-13 and OD-17 item 3 to confirm. PA-F-23 (S2) should be settled before or within this prompt |
| CX-1.07 | authorization.md "Granting system roles (SDE-1)"; multi-tenancy "Four isolation layers"; 03 matrix; 08 users and invitations; 07 memberships, roles, invitations | **No** | PA-F-22: who may change the role of, or deactivate, an ORG_OWNER or ORG_ADMIN, and whether `POST /users` follows the grant table. OD-10, OD-14 and OD-15 still open; the documents assume their recommendations |
| CX-1.08 | 03 "SDE-1 screens and routes"; authentication "SPA token handling" | Yes | The users screen's allowed actions depend on PA-F-22 |
| CX-1.09 | 07 borrowers; privacy-and-consent "Encryption and keys", "Logging redaction"; 08 PII convention; OpenAPI borrower paths | Yes | OD-12 to confirm (07 already assumes option (a)) |
| CX-1.10 | 06 "LoanApplication"; 07 loan_products, loan_applications, application_state_history; 08 "Idempotency and concurrency" | Yes | — |
| CX-1.11 | 06 "Document"; 07 documents, "MongoDB collections"; 11 "Upload controls" | Yes | — (PA-F-09 closed) |
| CX-1.12 | financial-data "Rounding policy", "Golden examples", "Ratios"; OpenAPI EmiRequest, EmiResult, DtiRequest, DtiResult, DashboardSummary | Mostly | PA-F-10: rounding boundary below 1000, and `capped` is optional in OpenAPI |
| CX-1.13 | multi-tenancy "Isolation test suite"; 13 "Test types" (Contract row with fallback), "Mandatory suites"; 12 "GitHub Actions"; engineering-gates | Yes | OD-17 item 1 (ajv) and OD-06e (gitleaks) to decide; the fallback is specified (PA-F-03 closed) |

## Findings by severity

### Round-1 findings: status in round 2

| ID | Round-1 severity | Status now | Evidence |
|---|---|---|---|
| PA-F-01 | S1 | **Closed** | authentication.md "Acceptance rules" table covers every case; FR-IAM-05 extended; T-37; test row in 13 (R1). Residual gaps are new finding PA-F-23 (S2) |
| PA-F-02 | S1 | **Closed** | authorization.md "Granting system roles (SDE-1)" with rows for ORG_OWNER and ORG_ADMIN; rule 4 bans a self role change; FR-IAM-12 (R1). The revocation side is new finding PA-F-22 |
| PA-F-03 | S1 | **Closed** | ajv at SDE-1 under OD-17 item 1; roadmap decision point; Zod fallback in 13 (R1) |
| PA-F-04 | S2 | **Closed** | 30 roadmap rows, 0 level mismatches (7.2b) |
| PA-F-05 | S2 | **Closed** | issues=0 (7.2a/b) |
| PA-F-06 | S2 | **Closed** | steps 4 `rateLimitIp` and 6 `rateLimitUser`; no other document describes the old order (R1) |
| PA-F-07 | S2 | **Closed** | 22 catalogue rows; no environment variable named elsewhere is missing (R1) |
| PA-F-08 | S2 | **Closed** | 16 screen rows with routes, permissions, endpoints and gate steps (R1) |
| PA-F-09 | S2 | **Closed** | "Escaped names" and "Object streams" limits stated (R1) |
| PA-F-10 | S2 | **Open** (fix incomplete) | See below |
| PA-F-11 | S2 | **Closed** | No body logging in 08 and privacy-and-consent; fullName and dateOfBirth paths; name and date of birth in the redaction test (R1) |
| PA-F-12 | S2 | Open | 0 hits in 07 (7.2d) |
| PA-F-13 | S2 | **Closed** | "Level note on NFR-SEC-04" in 04; "Reporting module level" in 06 (R1) |
| PA-F-14 to PA-F-21 | S3 | Open | Re-checked in R1; unchanged |

### Open findings

| ID | Severity | Area | File and heading | Finding | Evidence | Recommended fix |
|---|---|---|---|---|---|---|
| PA-F-22 | S1 | Authorization | authorization.md "Granting system roles (SDE-1)"; 08 `POST /users`, `PATCH /users/{id}/role`, `POST /users/{id}/deactivate`; OpenAPI the same three operations | **Revoking roles is unspecified, and one grant route is not covered.** (1) The table governs only the role being *given*. Nothing governs the target's *current* role. An ORG_ADMIN holds `users:manage`, so as written it may set an ORG_OWNER's or another ORG_ADMIN's role to AUDITOR (a role in its row) or deactivate them. The only limit is the last-owner rule. An administrator could thereby strip every owner but one, contrary to the intent of rule 3. (2) `POST /users` (users:manage; OD-14 draft "creates an invitation") takes `{ email, role }`, but "Where grants happen" lists only the other two routes. Its OpenAPI description states no grant rule. | "a grant is any request that gives a user a system role"; lists only `POST /auth/invitations` and `PATCH /users/{id}/role`. Deactivate description: only "Deactivating the last active ORG_OWNER returns 422". UserCreateRequest requires `email`, `role` (7.4 P1) | Add a rule that a role change or deactivation is allowed only when the actor could grant the target's *current* role (otherwise 403 FORBIDDEN, nothing written). Add `POST /users` (and re-invitation, which revokes a pending invite) to the routes the table governs. Extend FR-IAM-12, the OpenAPI descriptions and the role negative tests. CX-A.R05. |
| PA-F-10 | S2 | Money and ratios | financial-data-architecture.md "Ratios" (SDE-1 calculator cap); OpenAPI `DtiResult` | **The cap is applied to the exact ratio, but rounding happens afterwards.** A ratio in [999.99995, 1000) is not capped ("the cap never fires below 1000"), yet rounds half-even to 1000.0000. That breaks the `DtiResult.dti` pattern, and at SDE-2 overflows `NUMERIC(7,4)`. Also, the text says `capped` is false otherwise, but `capped` is not in `required`. | Recomputed: income 100000, obligations 99999996 gives exact 999.99996 and rounded 1000.0000, which fits neither the pattern nor NUMERIC(7,4) (7.2k). `"required":["dti"]` (7.2i) | Apply the cap to the rounded value (rounded ≥ 1000.0000 → "999.9999", capped true) for both the calculator and storage, add golden case D4 (999.99996 → "999.9999", true), and make `capped` required. CX-A.R06. |
| PA-F-23 | S2 | Authentication | authentication.md "Invitation acceptance (FR-IAM-05)", "Rules for every authentication response"; threat-model.md | **Three acceptance edge cases are not handled or threat-modelled.** (1) No step anywhere proves the invitee owns the email. At SDE-1 the inviting admin holds the link, so it can accept an invitation for an email with no account and choose its password, creating a global account for someone else's address. Because existing users must now prove the password, the real owner can then neither accept another lender's invitation nor register, and has no reset before SDE-2. (2) The paragraph "Not revealing whether an account exists" is not true for the token holder: without `fullName`, a new email gets 400 VALIDATION_FAILED and an existing one gets 401. Registration's 409 (T-24) already reveals this, so the harm is small, but the claim and NFR-SEC-09 overstate. (3) From SDE-2, existing-user acceptance returns a session ("201 with a session") without the MFA step that login requires. | "fullName and password are required ... (400 VALIDATION_FAILED otherwise)"; "Existing user, correct password ... 201 with a session"; grep finds no email-ownership verification (7.4 P2) | Record the email-ownership gap as a threat with its SDE-1 residual risk and its SDE-2 closure (password reset, email delivery). Make the acceptance response for a missing `fullName` independent of account existence, or correct the claim. State that from SDE-2 acceptance by an MFA-enrolled or MFA-mandatory user goes through the MFA challenge. CX-A.R06. |
| PA-F-24 | S2 | Authorization (separation of duties) | authorization.md "Granting system roles (SDE-1)" rule 2; threat-model T-37 residual risk; ENGINEERING_STATUS "Accepted risks" | **An ORG_ADMIN may grant UNDERWRITER and SENIOR_UNDERWRITER.** Using two addresses it controls (nothing verifies email ownership, PA-F-23), one administrator can hold both the maker and the checker role from SDE-2, which defeats FR-UW-04. Rule 2 protects only policy and model authority. T-37 records part of this as residual risk, but no owner has accepted it ("Accepted risks: none yet"). **Why S2, not the S1 floor for authorization gaps:** the behaviour is specified, not missing, and underwriting starts at SDE-2. It needs a user decision, not a guess. | T-37 residual: "ORG_ADMIN can still grant CREDIT_ANALYST or underwriter roles to a second account it controls"; "Accepted risks: none yet" (7.4 P3) | **User decision before SDE-2:** either accept it with a dated owner note in ENGINEERING_STATUS, or restrict SENIOR_UNDERWRITER (or both underwriting roles) to ORG_OWNER grants, or add owner notification of every grant. |
| PA-F-12 | S2 | Database (later levels) | data-processing "BullMQ queue catalogue"; 04 FR-PF-04, FR-ML-03 | Unchanged from round 1. DPD snapshots, batch progress, segment assignment and review tasks have no table in 07. | 0 hits each in 07 (7.2d) | Add summary rows to 07 "Later-level tables", or accept with a dated note before SDE-3. |
| PA-F-14 | S3 | Open decisions | decisions/open-decisions.md | Unchanged. 15 OD rows say "ADR: none yet". | 7.2j, R1 | Link each to the ADR it would change, or state that its decision creates one. |
| PA-F-15 | S3 | Database and events | 07 "Later-level tables" (outbox_events), "Hot queries"; 10 "Transactional outbox" | Unchanged. 10 has topic, correlation_id, causation_id, traceparent, publish_attempts, last_error and index `(created_at, id)`; 07 has none of these. | R1 | Align 07 with 10. |
| PA-F-16 | S3 | Audit | 02 "Audit event catalogue (proposed)" | Unchanged. `user.password_reset` is used by authentication.md but missing from the catalogue. | count 0 in 02 (R1) | Add it. |
| PA-F-17 | S3 | Events | 10 "Topic catalogue" | Unchanged. loan.booked is mapped to two topics with no dual-publication statement. | 7.2g: "not found" | State the dual publication and the eventId for each. |
| PA-F-18 | S3 | Operations | observability-strategy.md; failure-mode-analysis.md | Unchanged, and wider than in round 1. Nine of 12 queues are never named in either document, including consent.purge (a retention obligation), portfolio.dpd and model.drift. | 7.2g queue table | Add rows and alerts at least for queues whose failure breaks an obligation. |
| PA-F-19 | S3 | Product | 01 "Personas summary"; 03 J1 | Still open, and CX-A.R01 made it worse. In J1, Priya "becomes ORG_OWNER" and in step 3 invites Neha as RISK_MANAGER. The new failure path then says "Priya (ORG_ADMIN) invites someone as RISK_MANAGER ...: 403". | 03 lines 93, 128, 141 (R1) | Use one role per persona per journey; for example, name another actor as the ORG_ADMIN in the failure paths. |
| PA-F-20 | S3 | Source document | blueprint | Unchanged (same as F-A.01). Plain-text export, 6 headings. | R1 | User decision. |
| PA-F-21 | S3 | Audit method | not applicable | Unchanged. The master prompt's A1–A14 definitions are not in the repository: CX-AUTO.md names "Phase A deliverables A1 to A14" without defining them. | R1 | Add the list, or accept the label match. |
| PA-F-25 | S3 | Traceability | 08 "Endpoint catalogue" rows for `POST /auth/invitations` and `PATCH /users/{id}/role`; authorization.md "Requirements" line; 08 "Rate limits" "Tests implied" | (1) FR-IAM-12 is in OpenAPI `x-credx-requirements` but not in the 08 rows or the authorization.md Requirements line. (2) The rate-limit order test is tagged `NFR-SEC-09`, which is "Safe errors", not rate limiting. | 7.2c/7.2h "only in OpenAPI: FR-IAM-12"; 7.4 P4 | Add FR-IAM-12 to both places. Retag the rate-limit test with the requirement it verifies (FR-IAM-04 for auth routes; NFR-SEC-01 has no rate limit, so consider a note under NFR-PERF-01 or SC-28). |

**Re-check result in one line:** closed: PA-F-01 to PA-F-09, PA-F-11 and PA-F-13 (11 findings). Open: PA-F-10, PA-F-12, PA-F-14 to PA-F-21 (10 findings). New: PA-F-22 to PA-F-25.

## Open decisions

All 24 OD rows (OD-01 to OD-17, with OD-06a to OD-06g) are Open (7.2j). These need the product owner before particular prompts:

| Before | Decisions | Why |
|---|---|---|
| CX-1.01 | OD-06g (eslint-plugin-boundaries) | Boundary lint is an SDE-1 gate check |
| CX-1.04 | OD-17 item 2 (Vite React plugin, Tailwind integration) | Needed to build the web app |
| CX-1.06 | OD-17 item 3 (cookie parsing, or the internal helper); OD-13 (users in several organizations) | Login, refresh and invitation acceptance depend on them |
| CX-1.07 | OD-10 (permission names), OD-14 (`POST /users`), OD-15 (invitation delivery at SDE-1) | The documents follow the recommended options. OD-14 also decides part of PA-F-22 |
| CX-1.09 | OD-12 (phone blind index at SDE-1) | 07 already includes `phone_bidx` |
| CX-1.13 | OD-17 item 1 (ajv), OD-06e (gitleaks) | Contract tests and NFR-SEC-02 evidence |
| All levels | OD-05, OD-07, OD-08, OD-09 | Blueprint working assumptions to confirm |
| Before SDE-2 | PA-F-24 (accept or restrict ORG_ADMIN grants of underwriting roles); OD-01, OD-02, OD-06a, OD-06b, OD-06f, OD-11, OD-15 (email provider), OD-17 item 4 | Python service, charts, browser tests, MFA roles, separation of duties |
| SDE-3 and later | OD-03, OD-04, OD-06c, OD-06d, OD-16 | Kafka, load tests, observability, cluster add-ons |

## Next steps

1. **Required:** run **CX-A.R05** (PA-F-22) from [remediation-prompts.md](remediation-prompts.md).
2. **Recommended before CX-1.06 and CX-1.12:** run **CX-A.R06** (PA-F-10, PA-F-23, PA-F-25).
3. **User decisions:**
   - PA-F-24, before SDE-2;
   - accept or schedule PA-F-12 and the S3 findings, with dated owner notes in ENGINEERING_STATUS.md.
4. **Re-audit:** run CX-A.07 again, **in a new Claude Code session**. engineering-gates.md requires a fresh-session audit for a gate pass; this run was a subagent of the building session. Phase B (SDE-1) prompts are generated only after a PASS.
5. **Stale index row:** docs/README.md still describes remediation-prompts.md as "Remediation prompts CX-A.R01 to CX-A.R04". This run was allowed only to add index rows, so it added rows for the round-1 archive files and left that description unchanged.
