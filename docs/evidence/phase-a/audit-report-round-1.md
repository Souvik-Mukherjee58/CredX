# Phase A audit report (CX-A.07)

- **Audited commit:** `58a6098d77a197374d990113f7b7aaa3ae3160a9` on `main`, from a fresh clone of https://github.com/Souvik-Mukherjee58/CredX.
- **Date:** 2026-12-09.
- **Raw evidence:** [command-output.txt](command-output.txt). Every result below has its command output there.
- **Traceability:** [traceability-matrix.md](traceability-matrix.md).
- **Remediation:** [remediation-prompts.md](remediation-prompts.md).

## Summary and verdict

**Verdict: FAIL.**

The verdict rule in CX-A.07 section 7.8 allows a PASS only with zero open S0 and S1 findings. This audit has three open S1 findings, so it fails:

| Severity | Finding | Why it blocks |
|---|---|---|
| S1 | PA-F-01 | Invitation acceptance by someone who already has a CredX account is not specified. Built as written, it could let an admin of one tenant take over a user of another tenant. Blocks CX-1.07. |
| S1 | PA-F-02 | There is no SDE-1 rule for who may grant which system role, so there are two readings. Under one, ORG_ADMIN can grant RISK_MANAGER to an account it controls. Under the other, ORG_ADMIN cannot invite an analyst. Blocks CX-1.07. |
| S1 | PA-F-03 | Contract tests against OpenAPI are required from SDE-1, but the only JSON Schema validator is registered for SDE-2 and still Proposed. Blocks CX-1.13. |

**Findings by severity:**

| S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|
| 0 | 3 | 10 | 8 | 21 |

**What passed:**
- **Documents:** all Phase A documents exist, and the docs checker exits 0.
- **IDs:** all 118 requirement IDs are defined once, and no document references an undefined ID.
- **Permissions:** the four permission sources agree exactly.
- **Error codes:** one set of 16 codes is used everywhere.
- **OpenAPI:** it matches the 08 SDE-1 catalogue exactly (27 paths, 36 operations, every `$ref` resolves).
- **Golden EMI examples:** all three recompute exactly to the paisa.
- **Scans:** the restriction, fabrication and personal-data scans are clean.

**Independence:** this audit ran in a separate session from the one that wrote the Phase A documents.
- **What I was given:** the user gave me a handover summary written by the authoring session.
- **How I used it:** I read it, but every statement in this report comes from the files.
- **One mismatch:** the handover says there are 56 NFR IDs, but `04-requirements.md` defines 45, with 73 FR, which makes 118.

## Scope and method

**Read in full:**
- the blueprint;
- `docs/README.md`, `decisions/open-decisions.md` and `ENGINEERING_STATUS.md`;
- every product, architecture, security, roadmap and ADR document;
- the OpenAPI file.

**How checks ran:**
- **Before reading:** the docs checker, `git status` and a file inventory, run before reading any document.
- **Consistency checks 7.2a to 7.2k:** `grep`, `comm` and `node -e` scripts with no packages.
- **Golden examples:** recomputed with a throwaway Python script using only the standard `decimal` module, deleted after the run.
- **Where the scripts live:** outside the repository. Their output is in `command-output.txt`. `docs/evidence/` is excluded from every scan.

**Limits of this audit:**
- **Master prompt not in the repository:** the definitions of deliverables A1 to A14 and the "section 7" list come from the master prompt, which is not in the repository. A1 to A14 were matched to documents by their "(An)" title labels; the 25 deliverables were matched by name (PA-F-21).
- **Diagrams not rendered:** Mermaid diagrams were not rendered, because no renderer is installed. Only their text was read.
- **OpenAPI not fully validated:** the OpenAPI file was checked for parse, reference resolution, operation ids, error responses and If-Match. It was not run through a full OpenAPI 3.1 validator, because no package may be added.
- **AC-5 in this clone:** a fresh clone has a clean working tree, so `git status` can show AC-5 directly here.

**Existing files (section 5):** the repository holds 52 tracked files, listed with sizes and commit times in `command-output.txt`, section 0.
- **Missing files:** none. Every file named in the CX-A.01 to CX-A.06 prompt-log rows exists.
- **Modification times:** all files carry commit times between 00:31:04 and 00:31:15 on 2026-12-09 (one commit per file).

## Completeness table

| Item | File and heading | Status | Notes |
|---|---|---|---|
| Product requirements document | product/01-prd.md | Complete | Vision, scope, assumptions, constraints, metrics, release slicing, risks |
| Functional requirements | product/04-requirements.md "Functional requirements" | Complete | 73 FR with module, capability, level, acceptance criterion and verification |
| Non-functional requirements | product/04-requirements.md "Non-functional requirements" | Complete | 45 NFR, each with a target, a measurement method and a level |
| User personas | product/01-prd.md "Personas summary"; product/03-roles-and-workflows.md "Personas" | Complete | Priya's role is inconsistent (PA-F-19) |
| User journeys | product/03-roles-and-workflows.md "Journeys" J1 to J9 | Complete | |
| Domain-driven module boundaries | architecture/06-domain-model.md "Module catalogue"; 05 "Module boundaries" | Complete | |
| Domain model | architecture/06-domain-model.md | Complete | Seven state machines, aggregates, value objects, domain events |
| Entity relationship diagrams | architecture/07-database-architecture.md "Entity relationship diagrams" | Complete | Four diagrams; not rendered |
| Database schema | architecture/07-database-architecture.md "SDE-1 table specifications", "Later-level tables (summary)" | Complete | Full specifications for SDE-1; summaries for later levels by design. Four later-level stores have no table yet (PA-F-12) |
| Database ownership map | 07 "Store ownership map" | Complete | |
| API architecture | architecture/08-api-architecture.md | Complete | Rate-limit ordering is ambiguous (PA-F-06) |
| API contracts | api/openapi.v1.json | Complete | SDE-1 operations only, by design |
| Authentication architecture | architecture/authentication.md | Complete | Existing-user acceptance is missing (PA-F-01) |
| Authorization architecture | architecture/authorization.md | Complete | No SDE-1 role-grant rule (PA-F-02) |
| Multi-tenancy architecture | architecture/multi-tenancy.md | Complete | |
| Financial data architecture | architecture/financial-data-architecture.md | Complete | |
| ML architecture | architecture/09-ml-architecture.md | Complete | |
| Data processing architecture | architecture/data-processing-architecture.md | Complete | |
| Event processing architecture | architecture/10-event-architecture.md | Complete | |
| Security threat model | security/threat-model.md | Complete | 36 threats |
| Testing strategy | architecture/13-testing-strategy.md | Complete | |
| Deployment architecture | architecture/12-deployment-architecture.md | Complete | |
| Observability strategy | architecture/observability-strategy.md | Complete | |
| Failure-mode analysis | architecture/failure-mode-analysis.md | Complete | 26 rows |
| Architecture decision records | adr/0001 to adr/0012 | Complete | All 12 have the seven required sections |
| A1 to A14 | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13 and roadmap/14, matched by "(An)" title label | Complete (by label) | Content was not checked against the master prompt's A-list (PA-F-21) |
| ADR sections | Context, Decision, Alternatives considered, Advantages, Disadvantages, Risks, Consequences | Complete | 12 of 12 |

Every 7.1 item exists. The FAIL comes from the S1 findings, not from a missing deliverable.

## Consistency results

| Check | Result | Evidence (command-output.txt section) | Findings |
|---|---|---|---|
| a. Requirement IDs | Pass | 118 defined, 0 duplicates, 0 referenced but undefined, 0 blueprint IDs missing; every FR has a module and a capability in C01–C30 | — |
| a/b. FR to capability, 04 versus 02 | Fail | 16 differences between the 04 Capability column and the 02 "Capability coverage" table | PA-F-05 |
| b. Capabilities | Partial | All 30 have a section in 02; the roadmap mentions only 3 capability IDs and maps none to a level | PA-F-04 |
| c. Permissions | Pass | authorization.md 39 tenant and 4 platform permissions, 03 matrix 39, 08 catalogue 37, OpenAPI 16. All set differences are empty except `applications:create` (alias with no route, OD-10) and `pii:read` (a query flag, not a route). Every OpenAPI operation has `x-credx-permission`. | — |
| c. OpenAPI against 08 | Pass | 36 SDE-1 rows in 08 equal 36 OpenAPI operations; 433 `$ref`s, none unresolved; If-Match on every PATCH, DELETE and action | — |
| d. Tables and collections | Pass, with gaps | No document names a table or collection that 07 lacks. 10 extends outbox_events beyond 07, and four later-level designs need storage with no table. | PA-F-12, PA-F-15 |
| e. State machines | Pass | OpenAPI ApplicationStatus has the 12 states of 06; actions submit and withdraw match the action endpoints; 02 and 03 use only those states | — |
| f. Error codes | Pass | 08, the OpenAPI ErrorCode enum and the 06 guards use the same 16 codes, each with one HTTP status | — |
| g. Events and queues | Pass, with gaps | Every topic and consumer group used anywhere is catalogued in 10. No document says Python writes to a database: the only hit is a rejected alternative in ADR-0010. Observability and failure modes cover queues generically and name few queues. | PA-F-17, PA-F-18 |
| h. Levels | Partial | Permission and endpoint levels agree; FR and endpoint levels agree. PII masking is SDE-1 in 08, 11 and authorization but NFR-SEC-04 is SDE-2. The reporting module is SDE-1 in 06 and SDE-2 in the blueprint. | PA-F-13 |
| i. Money and dates | Pass | No money as a JSON number or float anywhere. Money is a string pattern; Rate and DTI are strings; instants use `date-time`; business dates use `date`. The DTI calculator's out-of-range behaviour is unspecified. | PA-F-10 |
| j. Open decisions | Partial | Every Proposed package carries its OD. No proposed tool is described as in use. 15 OD rows say "ADR: none yet". | PA-F-14 |
| k. Golden examples | Pass | Recomputed: G1 EMI 1721049, interest 11957758, final 1721043; G2 EMI 833333, final 833337; G3 EMI 4463145, interest 1778872, final 4463147, and all six G3 rows match. Both identities hold for all three. | — |

## Restriction and honesty scans

| Scan | Result |
|---|---|
| Technology restrictions (all 21 terms) | 18 lines contain a restricted term; every one states an exclusion or a rejected alternative (listed in full in command-output.txt). No finding. |
| Metric values presented as measured | None. The hits are thresholds (PSI 0.1, 0.25), adoption margins (macro-F1 at least 3 points), formulas (Gini = 2 × ROC-AUC − 1) and a test fixture (PSI 0.3). |
| Latency or throughput presented as measured | None. Every value sits on a line labelled target, timeout, lease or limit. |
| NFR-PERF labelling (section 16) | All four NFR-PERF rows say "Target:" and name a measurement method and a level (SDE-3, SDE-3, SDE-3, Staff). |
| Compliance claims | None. privacy-and-consent.md says "no compliance is claimed". |
| Live integrations described as existing | None. |
| Real-looking personal data | None. Only fake examples appear: PAN ABCDE1234F, phone +91 90000 00000 and an `@example.com` address. |

## SDE-1 readiness

| Prompt | Needs (file and heading) | Specific enough? | Gaps |
|---|---|---|---|
| CX-1.01 | Blueprint section 11 repository structure; dependency-register "Node packages", "Test and quality packages"; ADR-0001 | Yes | Boundary lint needs OD-06g decided |
| CX-1.02 | 12 "Docker Compose (local and CI)"; 07 "Redis keyspace" (noeviction) | Mostly | No list of environment variables for `.env.example` (PA-F-07) |
| CX-1.03 | 08 "Conventions", "Middleware pipeline", "Response envelope and error model", "Health endpoints"; financial-data "Money representation", "Rounding policy"; 12 "Release, rollback and configuration" | Mostly | Rate limiter keyed by user id runs before authentication (PA-F-06); no configuration schema (PA-F-07) |
| CX-1.04 | Blueprint section 11 web layout; 11 "Browser security"; authentication "SPA token handling" | Partly | No screen, route or UI-kit inventory (PA-F-08); Vite React plugin needs OD-17 |
| CX-1.05 | 07 "PostgreSQL conventions", "SDE-1 table specifications" (organizations to audit_chain_heads), "Migration strategy" | Yes | — |
| CX-1.06 | authentication.md "Flows", "Tokens", "CSRF", "Lockout"; OpenAPI auth paths; 07 users, refresh_tokens | Yes | Refresh-cookie parsing needs OD-17 (or the internal helper option) |
| CX-1.07 | authorization.md; multi-tenancy.md "Four isolation layers"; 03 permission matrix; 08 users and invitations endpoints; 07 memberships, roles, invitations | **No** | PA-F-01 (existing-user acceptance), PA-F-02 (role-grant rule); OD-10, OD-13, OD-14, OD-15 open (the documents assume their recommendations) |
| CX-1.08 | authentication "SPA token handling"; 03 J1; OpenAPI organization and user paths | Partly | PA-F-08 |
| CX-1.09 | 07 borrowers; privacy-and-consent "Encryption and keys", "Logging redaction"; 08 PII convention; OpenAPI borrower paths | Mostly | Phone search needs OD-12 (07 already assumes option (a)); PA-F-11 |
| CX-1.10 | 06 "LoanApplication" (SDE-1 rows); 07 loan_products, loan_applications, application_state_history; 08 "Idempotency and concurrency" | Yes | — |
| CX-1.11 | 06 "Document" (upload row); 07 documents, "MongoDB collections", "Cross-store consistency"; 11 "Upload controls" | Mostly | PA-F-09 |
| CX-1.12 | financial-data "Rounding policy", "Golden examples", "Ratios"; OpenAPI EmiRequest, EmiResult, DtiRequest, DtiResult, DashboardSummary | Mostly | PA-F-10 |
| CX-1.13 | multi-tenancy "Isolation test suite"; 13 "Mandatory suites", "Test types"; 12 "GitHub Actions"; engineering-gates "Checks required at every gate" | **No** | PA-F-03; gitleaks needs OD-06e |

## Findings by severity

| ID | Severity | Area | File and heading | Finding | Evidence | Recommended fix |
|---|---|---|---|---|---|---|
| PA-F-01 | S1 | Authentication, tenant isolation | architecture/authentication.md "Invitation acceptance (FR-IAM-05)"; api/openapi.v1.json `AcceptInvitationRequest`, `Invitation.acceptUrl` | Acceptance when the invited email already belongs to a CredX user is unspecified: is the submitted password verified, set, or ignored? Users are global (OD-13), registration is public, and at SDE-1 the inviting admin receives the acceptance link. Any self-registered tenant admin can therefore invite another tenant's user and accept the invitation themselves. If the password is set, that is cross-tenant account takeover; if ignored, it adds a membership the person never agreed to. | "One transaction - user (if new), membership, accepted_at"; `required: ["token","password"]`; acceptUrl "Returned once, only in the creation response at SDE-1" | Specify that an existing user must prove the existing credentials: verify the password against the stored hash, never overwrite it, and return the generic failure (counted toward lockout) on a mismatch. Add an acceptance criterion, a test and a threat-model entry. |
| PA-F-02 | S1 | Authorization | architecture/authorization.md "Roles"; 08 `PATCH /users/{id}/role`, `POST /auth/invitations`; 11 SC-09 | There is no SDE-1 rule for which system roles ORG_OWNER and ORG_ADMIN may grant, or whether users may change their own role. The only no-escalation rule sits under "Custom roles (SDE-2)". Applied to system roles, ORG_ADMIN (no `borrowers:write`) could not invite a CREDIT_ANALYST, contradicting the Org Admin persona. Not applied, ORG_ADMIN can grant RISK_MANAGER (`policies:publish`, `models:approve`) to a second account it controls. | "No escalation: a user can create, edit or assign only roles whose permissions are a subset of their own." | Add an SDE-1 role-grant matrix: who may grant each system role through invitations and role changes, a ban on changing one's own role, and negative tests. |
| PA-F-03 | S1 | Testing, dependencies | 13 "Test types" (Contract row); dependency-register "Node packages" (ajv row); engineering-gates "Checks required at every gate" | OpenAPI contract tests start at SDE-1, and every gate needs schema tests on every endpoint. The only JSON Schema validator (ajv) is registered at SDE-2 and is Proposed under OD-17. CX-1.13 cannot meet the SDE-1 gate without guessing which validator it may use. | Contract row: "SDE-1 (OpenAPI)"; ajv row: "Proposed OD-17 \| SDE-2" | Move ajv's planned level to SDE-1 under OD-17, mark OD-17 as a decision needed before CX-1.13 in the roadmap, and state the fallback if it is declined. |
| PA-F-04 | S2 | Roadmap | roadmap/14-engineering-roadmap.md | The roadmap never maps capabilities C01–C30 to levels. Only three capability IDs appear, and those are SDE-2 group names. | grep finds 3 of 30 capability IDs in 14 | Add a capability-to-level table (first and full level) consistent with the 02 "Capability coverage" table. |
| PA-F-05 | S2 | Traceability | product/02-feature-specification.md "Capability coverage" | The coverage table was not updated after CX-A.02 and CX-A.05. 14 FR-to-capability pairs in 04 are missing from it (for example FR-IAM-10, FR-IAM-11, FR-ORG-06, FR-BOR-05, FR-RPT-03). C27 lists FR-ASM-01, which 04 does not map to C27. C21's first level SDE-2 conflicts with its listed FR-APP-02 (SDE-1). | 16 differences in command-output.txt 7.2a/b | Regenerate the coverage table from the 04 Capability column. |
| PA-F-06 | S2 | API | 08 "Middleware pipeline" step 4 and "Rate limits" | The rate limiter (step 4) runs before authentication (step 5) but is keyed by user id for authenticated routes. The blueprint carries the same contradiction. | "All other authenticated routes \| 300 requests per minute \| User id" | State whether the user-keyed limiter runs after `authenticate`, or keys on an unverified token subject with an IP fallback. |
| PA-F-07 | S2 | Configuration | 12 "Docker Compose", "Release, rollback and configuration"; 11 "Secrets management" | `.env.example` must list "every variable", and config is Zod-validated, but no document names the variables (database URLs, JWT key, master key, blind-index key, CORS origins, cookie settings). | grep finds no variable names | Add a configuration catalogue (name, required, secret, default, level). |
| PA-F-08 | S2 | Frontend | none | No screen, route or UI-kit inventory exists for the SDE-1 web prompts. Yet the SDE-1 gate requires a UI walkthrough of registration, login, borrower and application screens. | grep finds no screen or route inventory | Add an SDE-1 screen and route inventory with permission gating and the UI-kit component list. |
| PA-F-09 | S2 | Security | 11 "Upload controls" item 3 | The byte-level scan for `/JS`, `/JavaScript` and `/EmbeddedFile` does not see names inside compressed object streams, or names written with `#xx` escapes. The limitation is not stated, so the SDE-1 control promises more than it gives. | "rejected at upload (400 VALIDATION_FAILED) by a byte-level scan" | State the limitation, normalise `#xx` escapes before scanning, and keep the full check in the SDE-2 Python parsing step. |
| PA-F-10 | S2 | Money | financial-data "Ratios"; OpenAPI `DtiResult` | `DtiResult.dti` allows at most 999.9999, and storage caps at 999.9999 with DTI_CAPPED. The SDE-1 calculator's behaviour for a ratio of 1000 or more is not stated. | DtiResult pattern `^[0-9]{1,3}\.[0-9]{4}$` | Specify cap-and-flag (or 422) for the calculator and add a golden case. |
| PA-F-11 | S2 | Privacy | security/privacy-and-consent "Data inventory", "Logging redaction"; multi-tenancy "Isolation across stores and channels" | The inventory says borrower full_name is "Not logged", and logs carry "never borrower PII". The redaction paths, however, cover only PAN, phone, account numbers and secrets, and nothing states that request and response bodies are never logged. | "borrowers \| full_name, full_name_normalized \| Restricted-PII \| No (needed for search) \| Not logged" | State that pino-http never logs bodies, add name and date-of-birth paths, and extend the redaction test to the borrower name. |
| PA-F-12 | S2 | Database (later levels) | data-processing "BullMQ queue catalogue"; 04 FR-PF-04, FR-ML-03 | Four stores are designed but have no table in 07: DPD snapshots ("Upsert of DPD snapshot per (loan, business date)"), batch progress (`batch.rescore`), loan segment assignment (FR-PF-04) and review tasks (FR-ML-03). | 07 has 0 matches for segment, review task, DPD snapshot, batch | Add summary rows to 07 "Later-level tables" (SDE-3), or accept with a dated note for the SDE-3 prompts. |
| PA-F-13 | S2 | Levels | 04 NFR-SEC-04; 08 "Conventions" (PII); authorization "PII unmasking"; 11 "Security testing by level"; 06 module catalogue (reporting) | Masking and `pii:read` unmasking are designed and tested at SDE-1, but NFR-SEC-04 is SDE-2. The reporting module is "SDE-1 basic" in 06 but SDE-2 in the blueprint module table. Both are reasonable, but neither difference is recorded. | NFR-SEC-04 level SDE-2; pii:read level SDE-1 | Record both as deliberate refinements (or add an SDE-1 masking requirement ID) so the SDE-1 audit knows what to check. |
| PA-F-14 | S3 | Open decisions | decisions/open-decisions.md | 15 OD rows say "ADR: none yet": OD-06, OD-06a–f, OD-07 to OD-10, OD-12, OD-14, OD-16, OD-17. 7.2j asks every OD to link to its ADR. | "ADR: none yet" | Link each to the ADR it would change, or state that its decision will create one. |
| PA-F-15 | S3 | Database and events | 07 "Later-level tables" (outbox_events), "Hot queries"; 10 "Transactional outbox" | 10 adds topic, correlation_id, causation_id, traceparent, publish_attempts and last_error, and indexes `(created_at, id)`. 07 lists neither these columns nor that index. | 07: "Index (created_at) WHERE published_at IS NULL" | Align the 07 summary with 10. |
| PA-F-16 | S3 | Audit | 02 "Audit event catalogue (proposed)"; authentication "Password reset" | `user.password_reset` is used by authentication.md but missing from the catalogue. | `audit user.password_reset` | Add it to the catalogue. |
| PA-F-17 | S3 | Events | 10 "Topic catalogue" (domain events to topics) | `loan.booked` is mapped to both `credx.loan-applications.v1` and `credx.lms-loan-events.v1`, with no statement of whether both receive it, which one is authoritative, or how consumers deduplicate. | loan.booked listed under two topics | State the dual publication and the eventId used by each. |
| PA-F-18 | S3 | Operations | failure-mode-analysis.md; observability-strategy.md | Queues are covered generically. `consent.purge` (a retention obligation), `portfolio.dpd` and `model.drift` have no failure row or alert of their own. | grep: consent.purge 0 in both documents | Add rows and alerts for queues whose failure breaks an obligation. |
| PA-F-19 | S3 | Product | 01 "Personas summary"; 03 "Personas", J1 | Priya is ORG_ADMIN in 01, "becomes ORG_OWNER" in J1, and "(ORG_ADMIN, not ORG_OWNER)" in a J1 failure path. | "Priya (becomes ORG_OWNER)"; "Priya (ORG_ADMIN, not ORG_OWNER) publishes a policy" | Use one role per persona in each journey. |
| PA-F-20 | S3 | Source document | blueprint/CredX-Phase-A-Blueprint.md | F-A.01 is still open: the blueprint is a plain-text export with flattened tables. | ENGINEERING_STATUS open findings F-A.01 | User decision: re-export or accept. |
| PA-F-21 | S3 | Audit method | not applicable | The master prompt's definitions of A1–A14 and its "section 7" list are not in the repository. Completeness was judged by document labels and the 25 deliverable names in CX-A.07. | Not in repository | Add the master prompt's deliverable list to docs/, or accept the label match. |

## Open decisions

All 17 decisions (with OD-06a–g) are Open. These need the product owner before particular prompts:

| Before | Decisions | Why |
|---|---|---|
| CX-1.01 | OD-06g (eslint-plugin-boundaries) | The boundary lint is an SDE-1 gate check |
| CX-1.04 | OD-17 (Vite React plugin, Tailwind integration) | Needed to build the web app at all |
| CX-1.06 | OD-17 (cookie parsing, or the internal helper option); OD-13 (users in several organizations) | Login and refresh design depend on them |
| CX-1.07 | OD-10 (permission names), OD-14 (`POST /users`), OD-15 (invitation delivery at SDE-1) | The documents already follow the recommended options; confirm them |
| CX-1.09 | OD-12 (phone blind index at SDE-1) | 07 already includes `phone_bidx` (option (a)) |
| CX-1.13 | OD-06e (gitleaks), OD-17 (ajv) | SDE-1 gate evidence (NFR-SEC-02, contract tests) |
| All levels | OD-05, OD-07, OD-08, OD-09 (blueprint working assumptions) | Confirm before SDE-1 starts |
| SDE-2 | OD-01, OD-02, OD-06a, OD-06b, OD-06f, OD-11, OD-15 (email provider) | Python service, charts, browser tests, MFA roles |
| SDE-3 and later | OD-03, OD-04, OD-06c, OD-06d, OD-16 | Kafka, load tests, observability, cluster add-ons |

## Next steps

1. Run **CX-A.R01** (PA-F-01, PA-F-02) and **CX-A.R02** (PA-F-03) from [remediation-prompts.md](remediation-prompts.md). They are required.
2. Recommended before SDE-1: **CX-A.R03** (PA-F-06, PA-F-07, PA-F-08, PA-F-09, PA-F-10, PA-F-11) and **CX-A.R04** (PA-F-04, PA-F-05, PA-F-13).
3. S3 findings PA-F-14 to PA-F-21 and S2 finding PA-F-12 can be fixed later or accepted with a dated owner note in ENGINEERING_STATUS.md.
4. Decide the open decisions in the "Before CX-1.01" to "Before CX-1.13" rows above.
5. Run CX-A.07 again in a new session. Phase B (SDE-1) prompts are generated only after a PASS.
