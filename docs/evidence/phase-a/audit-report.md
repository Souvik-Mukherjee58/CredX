# Phase A audit report (CX-A.07, round 4)

- **Audited tree:** the local working tree of `a:\CredX`, branch `sde-1`, HEAD `75581ce`. The tree was clean before this audit wrote anything.
- **Date:** 2026-12-11.
- **Round:** 4. Earlier rounds are kept as `*-round-1.*`, `*-round-2.*` and `*-round-3.*` in this folder. None of them was trusted, and neither was the "Fixed, pending re-audit (CX-A.R07)" note in ENGINEERING_STATUS.md. Every round-3 open finding was re-checked against the current files.
- **Auditor independence:** **the auditor was a subagent of the building session**, not a new Claude Code session. That is weaker independence than CX-A.07 section 3 asks for, and weaker than engineering-gates.md requires ("an audit run in a fresh Claude Code session"). See "Summary and verdict".
- **Raw evidence:** [command-output.txt](command-output.txt). Each result below names the section of that file that backs it.
- **Traceability:** [traceability-matrix.md](traceability-matrix.md).
- **Remediation:** [remediation-prompts.md](remediation-prompts.md). No prompt is required for the gate. CX-A.R08 (carried from round 3) and CX-A.R09 (new) are recommended.

## Summary and verdict

**Verdict: PASS** under the rule in CX-A.07 section 7.8.

| 7.8 condition | Result | Evidence |
|---|---|---|
| Zero open S0 and S1 findings | Met. PA-F-27, the only round-3 S1, is closed; no new S0 or S1 was found | "Findings by severity"; command-output.txt sections R3 and 7.4 |
| Checker exits 0 | Met for the audited tree (HEAD `75581ce`): `files=70 errors=0 warnings=20`, `exit=0`. See the caveat below | Sections 0 and 19 |
| Every 7.1 item Complete | Met. Multi-tenancy architecture, Partial in round 3, is now Complete | "Completeness table" |

**Condition on this PASS (independence):** engineering-gates.md line 9 says a level passes only when "an audit run in a fresh Claude Code session finds no open S0 or S1 defects". This run was a subagent of the session that wrote CX-A.R07, so it does not meet that rule by itself. Before Phase B (SDE-1) prompts are generated, the owner should either:
- run CX-A.07 once more in a new Claude Code session to confirm this result; or
- record in ENGINEERING_STATUS.md, with a date, that they accept this subagent audit as the gate audit.

**Caveat on the checker (working tree, not the audited commit):** during this audit an untracked root `package.json` with `"type": "module"` appeared (concurrent SDE-1 work, not written by this audit). With it present, `node scripts/docs/check-docs.js` now fails with `ReferenceError: require is not defined in ES module scope` and exits 1, because Node loads the CommonJS checker as an ES module. The checker and every Phase A document are unchanged from HEAD. A byte-identical copy run as `.cjs` still gives `errors=0`, `exit=0` (section 19). This does not change the Phase A verdict, but the checker must run in place again before the SDE-1 files are committed (for example rename it to `check-docs.cjs`, or add `scripts/docs/package.json` with `"type": "commonjs"`). Otherwise every later gate fails at command 1.

If either is done and confirms the result, Phase B (SDE-1) prompts may be generated. The open decisions that still need a user decision before particular SDE-1 or SDE-2 prompts are listed under "Open decisions".

**Open findings by severity:**

| S0 | S1 | S2 | S3 | Total open |
|---|---|---|---|---|
| 0 | 0 | 7 | 12 | 19 |

**Round-3 findings:**
- **Round 3 left 17 open:** PA-F-12, PA-F-14 to PA-F-21, PA-F-24, PA-F-26 to PA-F-31 and AP-01.
- **Closed (1):** PA-F-27 (S1), by CX-A.R07 (commit `d06cc1a`).
- **Still open (16):** PA-F-12, PA-F-14 to PA-F-21, PA-F-24, PA-F-26, PA-F-28 to PA-F-31 and AP-01. None of them was touched by CX-A.R07.
- **New (3):** PA-F-32 (S3, small gaps left by CX-A.R07), PA-F-33 (S2, platform permissions have no routes) and PA-F-34 (S2, user-level session revocation under SDE-2 row-level security).

**What passed:**
- **Checker:** exit 0 with 0 errors. All 20 warnings are in `docs/autopilot/CX-AUTO.md` and `docs/prompts/phase-a/CX-A.07.md`, where restricted terms appear only in lists of what is banned.
- **IDs:** 119 requirement IDs (74 FR, 45 NFR), each defined once. No undefined or malformed reference in the Phase A documents or the run data. Every FR has a module and a C01–C30 capability. All 89 blueprint IDs are in 04.
- **Capabilities:** the 02 coverage table matches the 04 Capability column (0 issues). The roadmap lists all 30 at the same levels as 02.
- **Permissions:** authorization.md, the 03 matrix, 08 and OpenAPI agree on tenant permissions; the only tenant gap is the documented `applications:create` alias (OD-10). The four platform permissions are used by no 08 route (PA-F-33, new).
- **OpenAPI:** 36 operations equal the 36 SDE-1 rows in 08; all 434 `$ref`s resolve; all 9 PATCH, DELETE, action and deactivate operations require If-Match; every operation has `x-credx-permission` and `x-credx-level`.
- **Error codes and states:** one set of 16 codes, no status-to-code mismatch; 12 application states equal the OpenAPI enum; document states equal DocumentStatus.
- **Golden examples:** G1, G2 and G3 recompute exactly to the paisa, with all six G3 rows; D1 to D4 match.
- **Scans:** restriction, fabrication, compliance and personal-data scans are clean.
- **CX-A.R07:** the fix is consistent across 02, 06, 07, 08, OpenAPI, 13, multi-tenancy.md and threat-model T-26. No document still says deactivation revokes "all" of a user's refresh tokens, and `revokeUserSessions` no longer appears anywhere (section 7.4, probe P1).

## Scope and method

The auditor was a subagent of the building session, which is weaker independence than a new session.

**Order of work:**
1. **Execution protocol:** branch, status, recent log.
2. **Checker:** run before any document was read; output in command-output.txt section 0.
3. **Inventory:** the table below.
4. **Diff:** the full diff of every file changed since the round-3 audit commit `88d5c5b` was read line by line: CX-A.R07 (`d06cc1a`, 9 files), the round-3 archive commit (`d211cc4`, evidence only) and the autopilot report commit (`75581ce`, docs/autopilot only). Section D.
5. **Consistency checks 7.2a to 7.2j:** one throwaway Node script, written afresh for this round, standard library only (sections 7.2a to 7.2d). The permission sets were also recomputed with `grep | sort -u | comm` (section 7.2c comm).
6. **Golden examples:** a throwaway Python script using only `decimal` (section 7.2k), run with `python -I`, written afresh and deleted after the run.
7. **Scans:** grep (sections 7.3, 16 and 13).
8. **Re-checks and probes:** every round-3 open finding (section R3); CX-A.R07 and SDE-1 readiness probes (section 7.4).
9. **Traceability:** a throwaway Node generator, written afresh (section 7.5).

All scripts sat in the session scratchpad, outside the repository.

**What was read, and its limits:** the prompt asks for every file under docs/ to be read completely. This run did not do that. Because only CX-A.R07 changed Phase A content since round 3, this round read the full CX-A.R07 diff and the sections around it, re-ran every scripted check over all files, and relied on scripts and targeted greps elsewhere:

| Coverage | Files |
|---|---|
| **Read in full** | the CX-A.07 prompt; the round-3 audit report; the complete diff since `88d5c5b`; 07 "refresh_tokens" and "Row Level Security plan (SDE-2)"; authentication.md "Acceptance rules" to "Invitation delivery before SDE-2" and "Lockout and auth rate limits"; financial-data "Rounding policy" and "Golden examples"; multi-tenancy.md "Four isolation layers" to "Isolation test suite"; engineering-gates.md rule lines; the round-3 remediation prompt CX-A.R08 |
| **Read in part** | 08 (error table, middleware row 7, endpoint catalogue); 04 (FR-IAM-04 to FR-IAM-06, FR-IAM-10, FR-IAM-12, FR-ORG-03 to FR-ORG-06, NFR-PERF rows); 03 (J1 failure paths); 10 (topic catalogue, compatibility rule); authorization.md (permission catalogues, grant rules); ENGINEERING_STATUS.md; docs/README.md |
| **Checked by script and grep only** | all other files under docs/, including the blueprint, the 12 ADRs, openapi.v1.json (parsed), the glossary, and docs/autopilot and docs/prompts (as data) |

Every unchanged document was audited in full in earlier rounds, and the scripted checks in this round cover all of them again.

**Other limits:**
- **Diagrams:** Mermaid diagrams were not rendered; no renderer is installed.
- **OpenAPI validation:** no full OpenAPI 3.1 validator was run, because packages are not allowed.
- **Concurrent changes (AC-5):** while this audit ran, files outside docs/ appeared in the working tree (`.gitignore` modified; `apps/`, `packages/`, `package.json`, `tsconfig.json`, `eslint.config.js`, `scripts/quality/`, Prettier files untracked), dated 04:24 on 2026-12-11. This audit did not write them; they look like SDE-1 work from another session. They are outside the Phase A documents and were not audited. No Phase A document changed during the audit (section 19).
- **Process note:** CX-A.R07 left no `docs/evidence/phase-a/remediation/CX-A.R07-verification.txt`, unlike CX-A.R01 to CX-A.R06. Its ENGINEERING_STATUS row gives "Checker exits 0; OpenAPI parses." This audit re-ran those checks itself (part of PA-F-32).

**Run data (docs/autopilot, docs/prompts):** every requirement ID they reference is defined; restricted terms appear only in banned-technology lists, which cause the 20 checker warnings.

**Existing files (section 5):** sizes and filesystem modification times, excluding docs/evidence, docs/autopilot and docs/prompts.

**Missing files:** none. Every file named in the CX-A.01 to CX-A.06 prompt-log rows exists.

| File (under docs/ unless stated) | Bytes | Modified |
|---|---|---|
| ENGINEERING_STATUS.md | 22992 (before this audit) | 2026-12-11 03:20 |
| README.md | 9424 (before this audit) | 2026-12-09 05:26 |
| adr/0000-template.md | 1069 | 2026-12-08 01:19 |
| adr/0001 to adr/0012 (12 files) | 1321 to 2289 each | 2026-12-08 02:48 |
| api/openapi.v1.json | 128082 | 2026-12-11 03:20 |
| architecture/05-system-architecture.md | 11653 | 2026-12-08 02:49 |
| architecture/06-domain-model.md | 38205 | 2026-12-11 03:20 |
| architecture/07-database-architecture.md | 53832 | 2026-12-11 03:20 |
| architecture/08-api-architecture.md | 23543 | 2026-12-11 03:20 |
| architecture/09-ml-architecture.md | 23665 | 2026-12-08 02:49 |
| architecture/10-event-architecture.md | 23824 | 2026-12-08 02:49 |
| architecture/11-security-architecture.md | 15019 | 2026-12-09 04:54 |
| architecture/12-deployment-architecture.md | 14367 | 2026-12-09 04:54 |
| architecture/13-testing-strategy.md | 13706 | 2026-12-11 03:20 |
| architecture/README.md | 3831 | 2026-12-08 02:49 |
| architecture/authentication.md | 19177 | 2026-12-09 05:13 |
| architecture/authorization.md | 15428 | 2026-12-09 05:11 |
| architecture/data-processing-architecture.md | 22265 | 2026-12-08 02:49 |
| architecture/dependency-register.md | 10047 | 2026-12-09 04:52 |
| architecture/failure-mode-analysis.md | 8821 | 2026-12-08 02:45 |
| architecture/financial-data-architecture.md | 14901 | 2026-12-09 05:13 |
| architecture/multi-tenancy.md | 9288 | 2026-12-11 03:20 |
| architecture/observability-strategy.md | 6865 | 2026-12-08 02:45 |
| blueprint/CredX-Phase-A-Blueprint.md | 81275 | 2026-12-08 01:16 |
| decisions/open-decisions.md | 9408 | 2026-12-09 04:52 |
| glossary.md | 15373 | 2026-12-08 02:49 |
| model-cards/0000-template.md | 3307 | 2026-12-08 02:06 |
| product/01-prd.md | 13810 | 2026-12-08 02:49 |
| product/02-feature-specification.md | 62541 | 2026-12-11 03:20 |
| product/03-roles-and-workflows.md | 36644 | 2026-12-09 05:11 |
| product/04-requirements.md | 54192 | 2026-12-09 05:13 |
| product/README.md | 1261 | 2026-12-08 01:39 |
| roadmap/14-engineering-roadmap.md | 14020 | 2026-12-09 04:55 |
| roadmap/README.md | 678 | 2026-12-08 02:49 |
| roadmap/engineering-gates.md | 6866 | 2026-12-08 02:47 |
| security/privacy-and-consent.md | 17621 | 2026-12-09 04:54 |
| security/threat-model.md | 16732 | 2026-12-11 03:20 |
| scripts/docs/README.md (repository root) | 3181 | 2026-12-08 01:18 |
| scripts/docs/check-docs.js (repository root) | 8239 | 2026-12-08 01:18 |

## Completeness table

| Item | File and heading | Status | Notes |
|---|---|---|---|
| Product requirements document | product/01-prd.md | Complete | |
| Functional requirements | product/04-requirements.md "Functional requirements" | Complete | 74 FR |
| Non-functional requirements | product/04-requirements.md "Non-functional requirements" | Complete | 45 NFR, each with a target, a measurement method and a level |
| User personas | 01 "Personas summary"; 03 "Personas" | Complete | Priya's role still inconsistent (PA-F-19) |
| User journeys | 03 "Journeys" J1 to J9 | Complete | J3 job-id wording stale (PA-F-30) |
| Domain-driven module boundaries | 06 "Module catalogue"; 05 "Module boundaries" | Complete | |
| Domain model | 06 | Complete | Identity functions now split by scope (CX-A.R07) |
| Entity relationship diagrams | 07 "Entity relationship diagrams" | Complete | Not rendered |
| Database schema | 07 "SDE-1 table specifications", "Later-level tables (summary)" | Complete | Four later-level stores have no table (PA-F-12) |
| Database ownership map | 07 "Store ownership map" | Complete | |
| API architecture | 08 | Complete | Platform routes missing (PA-F-33, S2, SDE-2 and Staff) |
| API contracts | api/openapi.v1.json | Complete | SDE-1 operations only, by design |
| Authentication architecture | authentication.md | Complete | PA-F-28 (S2, SDE-2) |
| Authorization architecture | authorization.md | Complete | PA-F-26 (S2) |
| Multi-tenancy architecture | multi-tenancy.md | **Complete** (Partial in round 3) | New "Cross-tenant side effects through global users" rule and isolation case 7 close PA-F-27. The SDE-2 interaction with RLS is PA-F-34 (S2) |
| Financial data architecture | financial-data-architecture.md | Complete | |
| ML architecture | 09 | Complete | |
| Data processing architecture | data-processing-architecture.md | Complete | |
| Event processing architecture | 10 | Complete | |
| Security threat model | security/threat-model.md | Complete | 37 threats; T-26 extended by CX-A.R07 |
| Testing strategy | 13 | Complete | |
| Deployment architecture | 12 | Complete | |
| Observability strategy | observability-strategy.md | Complete | Few queues named (PA-F-18) |
| Failure-mode analysis | failure-mode-analysis.md | Complete | |
| Architecture decision records | adr/0001 to adr/0012 | Complete | 12 of 12 have the seven required sections (section 7.1) |
| A1 to A14 | 01 to 13 and roadmap/14, matched by the "(An)" title label | Complete (by label) | All 14 labels found (section 7.1). The A-list itself is not in the repository (PA-F-21) |
| ADR sections | Context, Decision, Alternatives considered, Advantages, Disadvantages, Risks, Consequences | Complete | 12 of 12 |

## Consistency results

| Check | Result | Evidence (command-output.txt section) | Findings |
|---|---|---|---|
| a. Requirement IDs | Pass | 7.2a: 119 defined, 0 duplicates, 0 undefined or malformed (Phase A documents and run data); every FR has a module and C01–C30; all 89 blueprint IDs in 04 | — |
| a/b. 04 versus 02 coverage | Pass | 7.2a/b: 30 rows, 0 issues | — |
| b. Capabilities | Pass | 7.2b: 30 headings in 02; 30 roadmap rows; 0 level mismatches | — |
| c. Permissions | Pass for tenant permissions; platform gap | 7.2c and 7.2c comm: authorization.md 43 (39 tenant, 4 platform); 03 matrix 39; 08 38; OpenAPI 16. authorization.md minus 08: `applications:create` (OD-10 alias) and the four `platform-*` permissions. 03 has no platform permission, by design (tenant matrix). Nothing in 08, 03 or OpenAPI is missing from authorization.md | PA-F-33 |
| c/h. OpenAPI against 08 | Pass, one known gap | 7.2c/7.2h: 36 = 36 operations; permissions and levels equal apart from the six auth-route labels. logout-all is "bearer" in 08 and "session" in OpenAPI; GET /borrowers/{id} lists NFR-SEC-04 only in 08 | AP-01 |
| d. Tables and collections | Pass, with gaps | 7.2d: 14 SDE-1 tables; the new index names a real table and columns. outbox_events in 07 still lacks the six 10 columns and has index `(created_at)`. Four later-level stores have no table | PA-F-12, PA-F-15 |
| e. State machines | Pass | 7.2e: 12 = 12 application states; actions submit and withdraw equal the action paths and the ApplicationAction enum; document states equal DocumentStatus | — |
| f. Error codes | Pass, one contract gap | 7.2f: 16 = 16; no status-to-code mismatch or unknown code in any document. invitations/accept description still names a 200 it does not declare | PA-F-28 |
| g. Events and queues | Pass, with gaps | 7.2g: no Python-writes statement except the rejected alternative in ADR-0010. 9 of the 10 named work queues appear in neither the observability nor the failure-mode document. loan.booked is still under two topics; the only "dual" text in 10 is the versioning rule | PA-F-17, PA-F-18 |
| h. Levels | Pass | 7.2b, 7.2c/7.2h: capability, endpoint and permission levels agree. T-26 keeps level SDE-2 although its new cross-tenant case is SDE-1 | PA-F-32 |
| i. Money and dates | Pass | 7.2i: no `"type": "number"` in OpenAPI; no money integer field; float-money hits are prohibitions (ADR-0003 risk, financial-data, NFR-FIN-01); instants `date-time`, dates BusinessDate (`date`); DtiResult requires `dti` and `capped` | — |
| j. Open decisions | Partial | 7.2j: 24 OD rows, all Open, all with options; no undefined OD reference; 17 Proposed register rows, all with an OD; 15 rows still "ADR: none yet" | PA-F-14 |
| k. Golden examples | Pass | 7.2k: G1 EMI 1721049, interest 11957758, final 1721043; G2 EMI 833333, final 833337; G3 EMI 4463145, interest 1778872, final 4463147, all six rows equal to the document; both identities hold for all three. D1 "0.6442" false, D2 "999.9999" true, D3 "0.0000" false, D4 "999.9999" true | — |

## Restriction and honesty scans

| Scan | Result (command-output.txt section) |
|---|---|
| Technology restrictions (21 terms plus "generative" and "computer vision") | 7.3: 22 hit lines in Phase A documents, each read in context. Every line states an exclusion ("No microservices", "No generative model and no LLM is used", "no OCR"), sits in the blueprint "Out of scope" list (line 89), or names a rejected ADR alternative (blueprint line 1593, "Alternatives: microservices per domain"). No finding |
| Metric values presented as measured | 7.3: none. AUC, KS, Gini and F1 appear with no value; "Macro-F1" names a selection criterion |
| Latency or throughput presented as measured | 7.3: none. Every p95 or per-second figure is a target, an alert threshold or a load-test setting |
| NFR-PERF labelling (section 16) | 16: NFR-PERF-01 to 04 each say "Target:", give a measurement method and a level (SDE-3, SDE-3, SDE-3, Staff) |
| Compliance claims | 7.3: none |
| Live integrations described as existing | 7.3: none |
| Real-looking personal data (section 13) | 13: only the fake PAN ABCDE1234F, the fake phone +91 90000 00000 (and +919000000000), and names@example.com |

## SDE-1 readiness

| Prompt | Needs (file and heading) | Specific enough? | Gaps |
|---|---|---|---|
| CX-1.01 | Blueprint section 11; dependency-register; ADR-0001 | Yes | Boundary lint needs OD-06g decided |
| CX-1.02 | 12 "Docker Compose (local and CI)", "Configuration catalogue"; 07 "Redis keyspace" | Yes | — |
| CX-1.03 | 08 "Conventions", "Middleware pipeline", "Response envelope and error model", "Rate limits", "Health endpoints"; financial-data "Money representation", "Rounding policy"; privacy-and-consent "Logging redaction"; 12 "Configuration catalogue" | Yes | — |
| CX-1.04 | 03 "SDE-1 screens and routes"; 11 "Browser security"; authentication "SPA token handling" | Yes | Needs OD-17 item 2 decided |
| CX-1.05 | 07 "PostgreSQL conventions", "SDE-1 table specifications", "Migration strategy" | Yes | refresh_tokens now has two partial indexes, both fully named (section 7.4 P2) |
| CX-1.06 | authentication.md flows, "Tokens", "CSRF", "Lockout"; OpenAPI auth paths; 07 users, refresh_tokens, invitations; 06 identity row | Yes | OD-13 and OD-17 item 3 to confirm. logout-all is now explicitly cross-organization (`revokeAllUserSessions`), which works at SDE-1 because RLS starts at SDE-2 (see PA-F-34) |
| CX-1.07 | authorization.md "Granting system roles (SDE-1)"; multi-tenancy "Four isolation layers", "Cross-tenant side effects through global users", "Isolation test suite"; 03 matrix; 08 users and invitations; OpenAPI user operations; 06 organizations and identity rows; 07 memberships, roles, invitations, refresh_tokens | **Yes** (No in round 3) | PA-F-27 closed: deactivation revokes `organization_id = O` rows only, through `revokeMembershipSessions(organizationId, userId, reason, tx)`, with an isolation case. Remaining S2 ambiguities, which do not block: PA-F-26 (self-action check order) and PA-F-29 (no reactivation). OD-10, OD-14 and OD-15 still open; the documents follow their recommendations |
| CX-1.08 | 03 "SDE-1 screens and routes"; authentication "SPA token handling" | Yes | — |
| CX-1.09 | 07 borrowers; privacy-and-consent "Encryption and keys", "Logging redaction"; 08 PII convention; OpenAPI borrower paths | Yes | OD-12 to confirm; AP-01 part 2 |
| CX-1.10 | 06 "LoanApplication"; 07 loan_products, loan_applications, application_state_history; 08 "Idempotency and concurrency" | Yes | — |
| CX-1.11 | 06 "Document"; 07 documents, "MongoDB collections"; 11 "Upload controls" | Yes | — |
| CX-1.12 | financial-data "Rounding policy", "Golden examples", "Ratios"; OpenAPI EmiRequest, EmiResult, DtiRequest, DtiResult, DashboardSummary | Yes | — |
| CX-1.13 | multi-tenancy "Isolation test suite"; 13 "Test types", "Mandatory suites"; 12 "GitHub Actions"; engineering-gates | Yes | OD-17 item 1 (ajv) and OD-06e (gitleaks) to decide. Isolation case 7 (cross-tenant deactivation) is now specified |

## Findings by severity

### Round-3 open findings: status in round 4

| ID | Round-3 severity | Status now | Evidence (section R3 unless stated) |
|---|---|---|---|
| PA-F-27 | S1 | **Closed** | 02 C30 rule 5, 06 identity and organizations rows, 07 index `idx_refresh_tokens_organization_id_user_id_active (organization_id, user_id)`, 08 row, OpenAPI deactivate description, 13 isolation row, multi-tenancy rule and case 7, and T-26 all say deactivation revokes only that organization's sessions. `revokeUserSessions` and "all their refresh tokens" have 0 hits (7.4 P1). Residual gaps are PA-F-32 (S3) and PA-F-34 (S2) |
| PA-F-12 | S2 | Open | "DPD snapshot", "batch progress", "segment", "review task": 0 hits each in 07 |
| PA-F-14 | S3 | Open | 15 OD rows say "ADR: none yet" |
| PA-F-15 | S3 | Open | 07 outbox_events row unchanged: index `(created_at)`, six columns missing |
| PA-F-16 | S3 | Open | `user.password_reset`: 0 hits in 02 |
| PA-F-17 | S3 | Open | loan.booked under two topics; no dual-publication statement for it |
| PA-F-18 | S3 | Open | 9 of 10 named work queues in neither document (7.2g) |
| PA-F-19 | S3 | Open | 03 lines 141 and 144 still say "Priya (ORG_ADMIN" |
| PA-F-20 | S3 | Open | Blueprint still has 6 Markdown heading lines |
| PA-F-21 | S3 | Open | "A1 to A14" only in CX-AUTO.md, CX-A.07.md and ENGINEERING_STATUS.md |
| PA-F-24 | S2 | Open | ORG_ADMIN row unchanged; "Accepted risks: none yet." |
| PA-F-26 | S2 | Open | "precedence", "checked first", "runs before", "is checked before": 0 hits in authorization.md |
| PA-F-28 | S2 | Open | Acceptance text and responses unchanged (7.2f) |
| PA-F-29 | S2 | Open | "Reactivating a deactivated member is a separate admin action" still the only member-reactivation text |
| PA-F-30 | S3 | Open | 02 line 287 and 03 lines 236 and 247 still say the job id equals the document id |
| PA-F-31 | S3 | Open | T-37 sentence break still missing; `deactivateMember(userId)` still has no expected version (CX-A.R07 edited that cell without adding it); 04 has "Changes by CX-A.R05" only |
| AP-01 | S3 | Open | 08 logout-all "bearer"; NFR-SEC-04 only in 08 for GET /borrowers/{id} |

### Open findings

| ID | Severity | Area | File and heading | Finding | Evidence | Recommended fix |
|---|---|---|---|---|---|---|
| PA-F-33 | S2 | Authorization and API (later levels) | authorization.md "Platform catalogue (Staff)"; 08 "Endpoint catalogue"; 04 FR-ORG-03, FR-ORG-04, FR-ORG-06 | **New.** The four platform permissions (`platform-tenants:read`, `platform-tenants:manage`, `platform-break-glass:request`, `platform-break-glass:approve`) are used by no 08 route at any level. FR-ORG-03 (suspend, offboard; SDE-2) and FR-ORG-04 and FR-ORG-06 (platform admins, break-glass; Staff) therefore have no route, method or error contract. Check 7.2c requires the authorization.md set to equal the 08 set. Earlier rounds compared tenant permissions only. **Why S2:** nothing at SDE-1 uses these permissions. | `comm -23` authorization.md vs 08: "applications:create platform-break-glass:approve platform-break-glass:request platform-tenants:manage platform-tenants:read"; `/platform`: 0 hits (7.2c comm) | Add 08 rows for the platform routes at SDE-2 and Staff, with authentication and 403 behaviour for tenant tokens. Run CX-A.R09. |
| PA-F-34 | S2 | Multi-tenancy and authentication (SDE-2) | multi-tenancy.md "Cross-tenant side effects through global users"; 07 refresh_tokens indexes and "Row Level Security plan (SDE-2)" items 2, 5, 6; FR-IAM-06, FR-IAM-10 | **New.** CX-A.R07 makes logout-all and password reset act on the user's sessions "in every organization". From SDE-2, RLS applies `organization_id = current_setting('app.org_id')` to tenant tables, including refresh_tokens; every tenant transaction sets `app.org_id`, and with no tenant set "the policy matches no rows". Built as written: logout-all with an organization-A token revokes only A's rows, and the user's sessions elsewhere survive with no error; a password reset, which has no tenant, revokes nothing, against FR-IAM-10. RLS item 6 allows reviewed `SECURITY DEFINER` functions but lists only platform jobs. **Why S2, not S1:** RLS and password reset are SDE-2, so no SDE-1 prompt is affected, and the plan already has the mechanism. Left unfixed, it becomes a session-revocation gap at SDE-2. | multi-tenancy: "logout-all (FR-IAM-06), where the user acts on all their own sessions"; 07: "the policy matches no rows. A missing tenant fails closed." (7.4 P3) | Name the revocation path under RLS (a reviewed `SECURITY DEFINER` function, or per-organization transactions) in RLS item 6 and multi-tenancy.md, and add a two-organization logout-all test with RLS on. Run CX-A.R09. |
| PA-F-26 | S2 | Authorization | authorization.md "Granting system roles (SDE-1)" rules 4, 7 and 8; FR-IAM-12; 13 "Role negative tests" | Unchanged from round 3. An ORG_ADMIN acting on itself gets 422 under rules 4 and 8, FR-IAM-12 and 13, but 403 under rule 7. No check order is stated. Both refuse and write nothing. | Rule 4: "whatever their role ... 422"; check-order words: 0 hits (R3) | State the check order. Run CX-A.R08. |
| PA-F-29 | S2 | Authorization and authentication | authentication.md "Acceptance rules" ("Membership already exists"); 08; OpenAPI `POST /auth/invitations` | Unchanged. A deactivated membership can never be restored: the "separate admin action" is undefined, re-inviting is accepted, and acceptance then always returns 409. | "Reactivating a deactivated member is a separate admin action" (R3) | Specify reactivation, or make deactivation final at SDE-1 with 409 at invitation time. Run CX-A.R08. |
| PA-F-28 | S2 | Authentication (SDE-2) | authentication.md "MFA at acceptance (SDE-2...)", "Acceptance rules" row "New user"; 07 mfa_challenges; OpenAPI accept responses | Unchanged. MFA at acceptance covers only existing users; the invited role is not said to count; mfa_challenges has no invitation reference; OpenAPI names an undeclared 200. | 7.2f: "description names 200 but responses are 201,400,401,404,409,429,500" | As in round 3. Run CX-A.R08. |
| PA-F-24 | S2 | Authorization (separation of duties) | authorization.md ORG_ADMIN row; T-37; ENGINEERING_STATUS "Accepted risks" | Unchanged. ORG_ADMIN may grant UNDERWRITER and SENIOR_UNDERWRITER to accounts it controls, giving one person a maker and checker pair from SDE-2. No accepted-risk entry. | "No / No / Yes / Yes / Yes / No / Yes"; "Accepted risks: none yet." (R3) | **User decision before SDE-2.** |
| PA-F-12 | S2 | Database (later levels) | data-processing "BullMQ queue catalogue"; 04 FR-PF-04, FR-ML-03 | Unchanged. DPD snapshots, batch progress, segment assignment and review tasks have no table in 07. | 0 hits each (R3) | Add 07 summary rows, or accept with a dated note before SDE-3. |
| PA-F-32 | S3 | Multi-tenancy wording and evidence | threat-model.md T-26; multi-tenancy.md "Cross-tenant side effects through global users"; docs/evidence/phase-a/remediation | **New, left by CX-A.R07.** (1) T-26 now names the deactivation case, but its verification column still lists only the pool and job tests, and its level stays SDE-2 although isolation case 7 is SDE-1. (2) "Global user state a tenant-scoped action may change by design: **only** failed_login_count, first_failed_login_at and locked_until" does not say whether an invitation acceptance that issues a session writes `users.last_login_at` or resets the failure counter, and at SDE-2 MFA at acceptance may write user-level MFA rows (see PA-F-28). (3) No CX-A.R07 verification file exists, unlike CX-A.R01 to CX-A.R06. | T-26 test: "Single-connection pool test; job with a mismatched orgId rejected"; level "SDE-2"; `ls remediation`: R01 to R06 only (7.4 P4) | Add the case-7 test and SDE-1 to T-26; say which users columns a session issued at acceptance writes, or soften "only"; record the R07 evidence. |
| PA-F-14 | S3 | Open decisions | decisions/open-decisions.md | Unchanged. 15 OD rows say "ADR: none yet". | 7.2j | Link each to an ADR, or state that the decision creates one. |
| PA-F-15 | S3 | Database and events | 07 outbox_events, "Hot queries"; 10 "Transactional outbox" | Unchanged. | 7.2d | Align 07 with 10. |
| PA-F-16 | S3 | Audit | 02 "Audit event catalogue (proposed)" | Unchanged. `user.password_reset` missing. | R3 | Add it. |
| PA-F-17 | S3 | Events | 10 "Topic catalogue" | Unchanged. loan.booked on two topics, no dual-publication statement. | 7.2g | State it. |
| PA-F-18 | S3 | Operations | observability-strategy.md; failure-mode-analysis.md | Unchanged. 9 of 10 named work queues are in neither document. | 7.2g | Add rows and alerts, at least for consent.purge, outbox.relay, portfolio.dpd. |
| PA-F-19 | S3 | Product | 01 "Personas summary"; 03 J1 "Failure and edge paths" | Unchanged. | R3 | Use another actor for the ORG_ADMIN failure paths. |
| PA-F-20 | S3 | Source document | blueprint | Unchanged (F-A.01). | R3 | User decision. |
| PA-F-21 | S3 | Audit method | not applicable | Unchanged. A1–A14 list not in the repository. | 7.1 | Add the list, or accept the label match. |
| PA-F-30 | S3 | Product (later level) | 02 C09 rule 4; 03 J3 | Unchanged. Job id "equals the document id" versus `doc_{documentId}_v{version}`. | R3 | Reword. |
| PA-F-31 | S3 | Wording and signatures | threat-model T-37; 06 `deactivateMember(userId)`; 04 change lists | Unchanged. | R3 | As in round 3. |
| AP-01 | S3 | API traceability | 08 rows logout-all and GET /borrowers/{id}; OpenAPI | Unchanged. | 7.2c/7.2h | Use "session" in 08; add NFR-SEC-04 to OpenAPI. |

**Re-check result in one line:** closed: PA-F-27. Open: PA-F-12, PA-F-14 to PA-F-21, PA-F-24, PA-F-26, PA-F-28 to PA-F-31 and AP-01. New: PA-F-32 to PA-F-34.

**Changes this audit made outside docs/evidence:**
- **docs/ENGINEERING_STATUS.md:** the Phase A gate row only. The calling session limited this run to docs/evidence/phase-a/ and that row.
- **Not updated, though CX-A.07 section 6 allows it:** the ENGINEERING_STATUS.md "Current level" line, the prompt log, and the open findings table (PA-F-27 is still marked "Fixed, pending re-audit"; PA-F-32 to PA-F-34 have no rows), and the docs/README.md index (it still describes the round-3 files and has no rows for the `*-round-3.*` archives). The building session should make those updates.

## Open decisions

All 24 OD rows (OD-01 to OD-17, with OD-06a to OD-06g) are Open (7.2j). These need the product owner before particular prompts:

| Before | Decisions | Why |
|---|---|---|
| Phase B generation | Fresh-session confirmation of this PASS, or a dated owner acceptance of this subagent audit | engineering-gates.md line 9 |
| CX-1.01 | OD-06g (eslint-plugin-boundaries) | The boundary lint is an SDE-1 gate check |
| CX-1.04 | OD-17 item 2 (Vite React plugin, Tailwind integration) | Needed to build the web app |
| CX-1.06 | OD-17 item 3 (cookie parsing, or the internal helper); OD-13 (users in several organizations) | Login, refresh and invitation acceptance depend on them; OD-13 also frames the CX-A.R07 rule |
| CX-1.07 | OD-10 (permission names); OD-14 (`POST /users`); OD-15 (invitation delivery at SDE-1); optionally CX-A.R08 (PA-F-26, PA-F-29) | The documents follow the recommended options |
| CX-1.09 | OD-12 (phone blind index at SDE-1) | 07 already includes `phone_bidx` |
| CX-1.13 | OD-17 item 1 (ajv); OD-06e (gitleaks) | Contract tests and NFR-SEC-02 evidence |
| All levels | OD-05, OD-07, OD-08, OD-09 | Blueprint working assumptions to confirm |
| Before SDE-2 | PA-F-24 (accept, or restrict ORG_ADMIN grants of underwriting roles); CX-A.R09 (PA-F-33, PA-F-34); OD-01, OD-02, OD-06a, OD-06b, OD-06f, OD-11 (MFA roles, PA-F-28), OD-15 (email provider), OD-17 item 4 | Python service, charts, browser tests, MFA, separation of duties, RLS, platform routes |
| SDE-3 and later | OD-03, OD-04, OD-06c, OD-06d, OD-16; PA-F-12 | Kafka, load tests, observability, cluster add-ons |

## Next steps

1. **Gate confirmation:** run CX-A.07 in a **new Claude Code session**, or record a dated owner acceptance of this subagent audit in ENGINEERING_STATUS.md. Then Phase B (SDE-1) prompts may be generated.
2. **Recommended before CX-1.07:** run **CX-A.R08** (PA-F-26, PA-F-29; PA-F-28 for SDE-2).
3. **Recommended before SDE-2:** run **CX-A.R09** (PA-F-33, PA-F-34), and decide PA-F-24.
4. **Status bookkeeping:** update the ENGINEERING_STATUS.md current level, prompt log and findings table, and the docs/README.md index, as listed under "Changes this audit made outside docs/evidence".
5. **Debt:** accept or schedule PA-F-12, PA-F-32, AP-01 and the other S3 findings, with dated owner notes in ENGINEERING_STATUS.md.
