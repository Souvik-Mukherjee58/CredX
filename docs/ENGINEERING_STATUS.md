# CredX Engineering Status

- **Current level:** SDE-1 quality gate passed on 2026-12-15 (round 2, subagent audit; see DECISIONS-PENDING item 22). SDE-2 work in progress. Phase A gate PASS in round 4 on 2026-12-11 (subagent audit; see DECISIONS-PENDING item 12).
- **Last gate passed:** none
- **Gate commit:** n/a

This is the living status document described in section 14 of the [Phase A blueprint](blueprint/CredX-Phase-A-Blueprint.md). Every prompt adds a row to the prompt log. A prompt may start only when every prompt it depends on has evidence recorded here.

## Status legend

These definitions come from the blueprint.

| Status | Meaning |
|---|---|
| Designed | Specified in the blueprint or Phase A documents; nothing built yet. |
| Implemented | Code exists, but its tests or gate evidence are incomplete. |
| Verified | Implemented, tested, and passed its level gate with recorded evidence. |
| Aspirational | A direction for later; not committed to any level. |

## Prompt log

| Prompt | Date | Branch | Result (Done / Partial / Failed) | Evidence | Notes |
|---|---|---|---|---|---|
| CX-A.01 | 2026-12-08 | main | Done | `node scripts/docs/check-docs.js` exits 0; the negative test reported all three planted defects and exited 1. Output is in the CX-A.01 final report. | Ran `git init -b main` (no commit). Created the docs workspace, the open-decisions log, the ADR template, the glossary and the docs checker. The blueprint was not modified. See finding F-A.01. |
| CX-A.02 | 2026-12-08 | main | Done | `node scripts/docs/check-docs.js` exits 0 with the requirement ID check active; counts and outputs are in the CX-A.02 final report. | Added product/01-prd.md, 02-feature-specification.md, 03-roles-and-workflows.md and 04-requirements.md. Added 18 new IDs (listed in 04-requirements.md) and OD-07 to OD-12. Populated requirement coverage. Extended the glossary. |
| CX-A.03 | 2026-12-08 | main | Done | Checker exits 0; openapi.v1.json parses (OpenAPI 3.1.0, 26 paths, 35 operations); path-coverage check found no mismatch; golden EMI examples satisfy both identities. Outputs are in the CX-A.03 final report. | Added architecture/05, 06, 07, 08, financial-data-architecture.md and api/openapi.v1.json. Added OD-13 and OD-14. Added error codes IDEMPOTENCY_KEY_REUSED, PAYLOAD_TOO_LARGE and SERVICE_UNAVAILABLE, and aligned NFR-FIN-03 in 04-requirements.md. Extended the audit event catalogue in 02 and the glossary. |
| CX-A.04 | 2026-12-08 | main | Done | Checker exits 0; 10 BullMQ queues and 7 topics catalogued; metric grep finds no metric values in 09. Outputs are in the CX-A.04 final report. | Added architecture/data-processing-architecture.md, 09-ml-architecture.md, 10-event-architecture.md and model-cards/0000-template.md. Versioned the document.process job id (06 and financial-data updated). Clarified profile DTI versus assessment DTI. Added processed_events to 07. Linked OD-03 and OD-04 to the event document (status unchanged). Extended the glossary. |
| CX-A.05 | 2026-12-08 | main | Done | Checker exits 0; 36 threats covering all six STRIDE categories; permission catalogue consistent with 03, 08 and OpenAPI; data inventory covers every PII column in 07; compliance grep clean. Outputs are in the CX-A.05 final report. | Added architecture/11-security-architecture.md, authentication.md, authorization.md, multi-tenancy.md, security/threat-model.md and security/privacy-and-consent.md. Added 11 requirement IDs and OD-15. Moved the invitation token and PAN or phone lookups out of URLs (08, 03, OpenAPI). Added dek columns and auth tables to 07; added password-reset and MFA endpoints to 08. |
| CX-A.06 | 2026-12-08 | main | Done | Checker exits 0; 12 ADRs pass the heading check; failure-mode table covers every component; every NFR has a verification method. Outputs are in the CX-A.06 final report. | Added architecture/12-deployment-architecture.md, 13-testing-strategy.md, observability-strategy.md, failure-mode-analysis.md, dependency-register.md, roadmap/14-engineering-roadmap.md, roadmap/engineering-gates.md and ADR-0001 to ADR-0012. Added OD-16 and OD-17; linked every OD to its ADR; added Related ADRs sections to earlier documents. |
| CX-A.07 | 2026-12-09 | main | Done (gate verdict FAIL) | [audit-report.md](evidence/phase-a/audit-report.md), [command-output.txt](evidence/phase-a/command-output.txt), [traceability-matrix.md](evidence/phase-a/traceability-matrix.md), [remediation-prompts.md](evidence/phase-a/remediation-prompts.md); checker exits 0 | Independent audit in a new session on a fresh clone of commit 58a6098. Findings: 0 S0, 3 S1, 10 S2, 8 S3. Remediation prompts CX-A.R01 to CX-A.R04 written. No product, architecture, security, roadmap or ADR document changed. |
| CX-A.R01 | 2026-12-09 | autopilot | Done | Checker exits 0; ID duplicate check empty; permission sets unchanged; OpenAPI parses. | Invitation acceptance by existing users and the SDE-1 system-role grant table (FR-IAM-12 added, FR-IAM-05 extended, T-37 added). Run by CX-AUTO against the CX-A.07 report in evidence/phase-a/. |
| CX-A.R02 | 2026-12-09 | autopilot | Done | Checker exits 0; ajv level SDE-1 in register, OD-17 and 13; roadmap has the OD-17 decision point. | Contract-test validator level and fallback (PA-F-03). No package approved; OD-17 stays Open. |
| CX-A.R03 | 2026-12-09 | autopilot | Done | Checker exits 0; OpenAPI parses; 08 SDE-1 paths still match OpenAPI. | Rate-limit split (IP before, user after authentication), configuration catalogue, SDE-1 screens and routes, PDF scan limits, DTI cap with golden cases D1-D3, no body logging and name and date-of-birth redaction (PA-F-06 to PA-F-11). |
| CX-A.R04 | 2026-12-09 | autopilot | Done | Checker exits 0; FR-to-capability comparison reports 0 differences; roadmap lists all 30 capabilities. | 02 coverage regenerated from 04, roadmap Capabilities by level, NFR-SEC-04 SDE-1 masking note, reporting module SDE-1 note (PA-F-04, PA-F-05, PA-F-13). |
| CX-A.07 (round 2) | 2026-12-09 | autopilot | Done (gate verdict FAIL) | [audit-report.md](evidence/phase-a/audit-report.md), [command-output.txt](evidence/phase-a/command-output.txt), [traceability-matrix.md](evidence/phase-a/traceability-matrix.md) (119 rows), [remediation-prompts.md](evidence/phase-a/remediation-prompts.md); checker exits 0 | Re-audit of HEAD 630dccf by a subagent of the building session (weaker independence than a new session). Round-1 findings: 11 closed, 10 open. New: PA-F-22 to PA-F-25. Open: 0 S0, 1 S1, 4 S2, 9 S3. Remediation prompts CX-A.R05 (required) and CX-A.R06 (recommended) written. Round-1 files kept as `*-round-1.*`. No product, architecture, security, roadmap or ADR document changed. |
| CX-A.R05 | 2026-12-09 | autopilot | Done | Checker exits 0; IDs, permissions, error codes and OpenAPI-versus-08 checks clean. | Current-role rule for role changes and deactivation, every grant route listed (POST /users, re-invitation), no self-deactivation (PA-F-22). PA-F-24 left to the owner. |
| CX-A.R06 | 2026-12-09 | autopilot | Done | Checker exits 0; D1 to D4 recomputed with decimal; DtiResult requires capped; OpenAPI parses. | DTI cap on the rounded value with D4; invitation acceptance signal stated and accepted under T-24 (option b); email ownership under T-37; MFA at acceptance from SDE-2; FR-IAM-12 traceability and rate-limit test tag (PA-F-10, PA-F-23, PA-F-25). |
| CX-A.07 (round 3) | 2026-12-09 | autopilot | Done (gate verdict FAIL) | [audit-report.md](evidence/phase-a/audit-report.md), [command-output.txt](evidence/phase-a/command-output.txt), [traceability-matrix.md](evidence/phase-a/traceability-matrix.md) (119 rows), [remediation-prompts.md](evidence/phase-a/remediation-prompts.md); checker exits 0 | Re-audit of HEAD 21d928b by a subagent of the building session (weaker independence than a new session). Of the 15 open after round 2, 4 closed (PA-F-10, PA-F-22, PA-F-23, PA-F-25) and 11 remain open, including AP-01. New: PA-F-26 to PA-F-31. Open: 0 S0, 1 S1, 5 S2, 11 S3. Remediation prompts CX-A.R07 (required) and CX-A.R08 (recommended) written. Round-2 files kept as `*-round-2.*`. No product, architecture, security, roadmap or ADR document changed. |
| CX-A.R07 | 2026-12-11 | sde-1 | Done | Checker exits 0; OpenAPI parses. | Deactivation revokes only that organization's sessions; general no-cross-tenant-side-effect rule; per-organization refresh-token index (PA-F-27). |
| CX-A.07 (round 4) | 2026-12-11 | sde-1 | Done (gate verdict PASS) | [audit-report.md](evidence/phase-a/audit-report.md); a309423 | Subagent of the building session; 0 S0, 0 S1, 7 S2, 12 S3 open, carried as debt. Independence caveat: DECISIONS-PENDING item 12. |
| CX-1.01 to CX-1.03, CX-1.05 to CX-1.07, CX-1.09 to CX-1.12 | 2026-12-11 | sde-1 | Done | b050b18; CI run 48679594306 green | API foundation, auth, tenancy, RBAC, borrowers, products, applications, documents, calculators, dashboard. Prompts were not written to docs/prompts/sde-1: the SDE-1 master prompt text was not available in this session (see RUN_LOG). |
| CX-1.04, CX-1.08 | 2026-12-11 | sde-1 | Done | 6b28c44; apps/web/e2e/sde1-journey.spec.js in CI run 48679594306 | Web app with every SDE-1 screen; axe on each journey screen. |
| CX-1.13 | 2026-12-11 | sde-1 | Done | 2ffc33e, 6b28c44, 761aa4a; CI run 48679594306: static, integration (106+ tests, coverage 96.9% lines), e2e, security all green | Isolation, roles, contract (ajv), redaction, fault injection, persistence check, CI, ADR-0013 to ADR-0015. |
| QR-0 (quality run, Phase 0) | 2026-12-15 | main | Done | [baseline.md](quality/baseline.md), [evidence/phase-0](evidence/phase-0/); CI run 49362370854 | `main` fast-forwarded to `sde-1` (owner decision, DECISIONS-PENDING item 4). Baseline measured, nothing changed. |
| QR-1 (quality run, Phase 1) | 2026-12-15 | main | Done; gate audit round 1 FAIL (3 S1), round 2 PASS | [evidence/phase-1](evidence/phase-1/README.md), [audit round 1](evidence/phase-1/audit/audit-report.md), [round 2](evidence/phase-1/audit/round-2/audit-report.md); CI runs 49397056780 and 49501706056 green | Typed route layer and layered modules; 0 type escapes; 250-line source cap, max-params 4, madge, dependency-cruiser, jscpd in CI; strict input on every route; endpoint matrix; React Hook Form with shared schemas; 71 web component tests; axe on all 16 pages; reactivation (PA-F-29); check order (PA-F-26); PA-F-24 safest option; Phase A document findings closed. |
| QR-2, QR-3 (quality run, Phases 2 and 3) | 2026-12-16 | main | Partial: stopped at a stop condition (Gate 2 failed 3 audit rounds) | [after.md](quality/after.md), [audit reports and remediation](evidence/final/audit/), [evidence/final](evidence/final/); CI run 49743468124 at de10ce5 | SDE-2 items 2.1 to 2.13 and SDE-3 items 3.1 to 3.5 built and tested; open S1 R3-F-01 (PDF scan denial of service), DECISIONS-PENDING 22 to 27 |

## Gate results

| Gate | Date | Commit audited | Verdict | Blocking findings | Evidence |
|---|---|---|---|---|---|
| Phase A | 2026-12-11 (round 4; round 3 at 21d928b FAIL, blocked by PA-F-27; round 2 at 630dccf FAIL, blocked by PA-F-22; round 1 at 58a6098 FAIL, blocked by PA-F-01 to PA-F-03) | 75581ce | PASS (CX-A.07 section 7.8), pending fresh-session confirmation required by engineering-gates.md | None (0 S0, 0 S1) | [audit-report.md](evidence/phase-a/audit-report.md) (round 3: [audit-report-round-3.md](evidence/phase-a/audit-report-round-3.md); round 2: [audit-report-round-2.md](evidence/phase-a/audit-report-round-2.md); round 1: [audit-report-round-1.md](evidence/phase-a/audit-report-round-1.md)) |
| SDE-1 quality (quality run Phase 1) | 2026-12-15 (round 2; round 1 FAIL with 3 S1, remediated) | b0e432b | PASS, pending fresh-session confirmation required by engineering-gates.md | None (0 S0, 0 S1) | [round 2](evidence/phase-1/audit/round-2/audit-report.md), [round 1](evidence/phase-1/audit/audit-report.md), [evidence](evidence/phase-1/README.md); CI run 49501706056 |
| SDE-2 quality (quality run Gate 2) | 2026-12-16 (round 3; rounds 1 and 2 FAIL) | de10ce5 | FAIL (stop condition reached) | R3-F-01 (S1): super-linear PDF scan | [round 3](evidence/final/audit/round-3-audit-report.md) |
| SDE-3 quality (quality run Gate 3) | 2026-12-16 (rounds 1 to 3) | de10ce5 | PASS, pending fresh-session confirmation | None (0 S0, 0 S1); S2 R3-F-03 open | [round 3](evidence/final/audit/round-3-audit-report.md) |

## Requirement coverage

This table was populated by CX-A.02 from [product/04-requirements.md](product/04-requirements.md). Every ID starts as Designed. A later prompt changes a row only with evidence.

| ID | Status (Designed / Implemented / Verified) | Evidence |
|---|---|---|
| FR-IAM-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-03 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-04 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js, apps/api/tests/security/hardening.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-05 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/roles.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-06 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-07 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/roles.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-08 | Designed | docs/product/04-requirements.md |
| FR-IAM-09 | Designed | docs/product/04-requirements.md |
| FR-IAM-10 | Implemented (links created by an operator; no email) | apps/api/tests/integration/password-reset.test.js |
| FR-IAM-11 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/roles.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-IAM-12 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/roles.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-ORG-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/isolation.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-ORG-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-ORG-03 | Designed | docs/product/04-requirements.md |
| FR-ORG-04 | Designed | docs/product/04-requirements.md |
| FR-ORG-05 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/roles.test.js, isolation.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-ORG-06 | Designed | docs/product/04-requirements.md |
| FR-BOR-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-BOR-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-BOR-03 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js, platform.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-BOR-04 | Designed | docs/product/04-requirements.md |
| FR-BOR-05 | Designed | docs/product/04-requirements.md |
| FR-CON-01 | Designed | docs/product/04-requirements.md |
| FR-CON-02 | Designed | docs/product/04-requirements.md |
| FR-CON-03 | Designed | docs/product/04-requirements.md |
| FR-DOC-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-DOC-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-DOC-03 | Designed | docs/product/04-requirements.md |
| FR-DOC-04 | Designed | docs/product/04-requirements.md |
| FR-DOC-05 | Designed | docs/product/04-requirements.md |
| FR-TXN-01 | Designed | docs/product/04-requirements.md |
| FR-TXN-02 | Designed | docs/product/04-requirements.md |
| FR-TXN-03 | Designed | docs/product/04-requirements.md |
| FR-FIN-01 | Implemented (awaiting SDE-1 gate) | packages/contracts/tests/finance.test.js (G1 to G3); CI run 48679594306 (commit 761aa4a) |
| FR-FIN-02 | Implemented (awaiting SDE-1 gate) | packages/contracts/tests/finance.test.js (D1 to D4); CI run 48679594306 (commit 761aa4a) |
| FR-FIN-03 | Designed | docs/product/04-requirements.md |
| FR-FIN-04 | Designed | docs/product/04-requirements.md |
| FR-FIN-05 | Designed | docs/product/04-requirements.md |
| FR-PRD-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-POL-01 | Designed | docs/product/04-requirements.md |
| FR-POL-02 | Designed | docs/product/04-requirements.md |
| FR-POL-03 | Designed | docs/product/04-requirements.md |
| FR-ASM-01 | Designed | docs/product/04-requirements.md |
| FR-ASM-02 | Designed | docs/product/04-requirements.md |
| FR-ASM-03 | Designed | docs/product/04-requirements.md |
| FR-APP-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js, journeys/sde1-gate.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-APP-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/unit/state-machine.test.js, lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-APP-03 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-APP-04 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-UW-01 | Designed | docs/product/04-requirements.md |
| FR-UW-02 | Designed | docs/product/04-requirements.md |
| FR-UW-03 | Designed | docs/product/04-requirements.md |
| FR-UW-04 | Designed | docs/product/04-requirements.md |
| FR-UW-05 | Designed | docs/product/04-requirements.md |
| FR-UW-06 | Designed | docs/product/04-requirements.md |
| FR-UW-07 | Designed | docs/product/04-requirements.md |
| FR-UW-08 | Designed | docs/product/04-requirements.md |
| FR-PF-01 | Designed | docs/product/04-requirements.md |
| FR-PF-02 | Designed | docs/product/04-requirements.md |
| FR-PF-03 | Designed | docs/product/04-requirements.md |
| FR-PF-04 | Designed | docs/product/04-requirements.md |
| FR-PF-05 | Designed | docs/product/04-requirements.md |
| FR-ML-01 | Designed | docs/product/04-requirements.md |
| FR-ML-02 | Designed | docs/product/04-requirements.md |
| FR-ML-03 | Designed | docs/product/04-requirements.md |
| FR-ML-04 | Designed | docs/product/04-requirements.md |
| FR-AUD-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/journeys/sde1-gate.test.js; CI run 48679594306 (commit 761aa4a) |
| FR-AUD-02 | Designed | docs/product/04-requirements.md |
| FR-AUD-03 | Designed | docs/product/04-requirements.md |
| FR-NOT-01 | Designed | docs/product/04-requirements.md |
| FR-RPT-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js (SDE-1 part); CI run 48679594306 (commit 761aa4a) |
| FR-RPT-02 | Designed | docs/product/04-requirements.md |
| FR-RPT-03 | Designed | docs/product/04-requirements.md |
| NFR-SEC-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/isolation.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/unit/platform.test.js; gitleaks in CI; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-03 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/auth.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-04 | Designed | docs/product/04-requirements.md |
| NFR-SEC-05 | Designed | docs/product/04-requirements.md |
| NFR-SEC-06 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/platform.test.js; nginx headers; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-07 | Designed | docs/product/04-requirements.md |
| NFR-SEC-08 | Implemented (awaiting SDE-1 gate) | apps/api/tests/unit/platform.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-09 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/hardening.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-SEC-10 | Designed | docs/product/04-requirements.md |
| NFR-SEC-11 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/hardening.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-FIN-01 | Implemented (awaiting SDE-1 gate) | apps/api/tests/contract/*.test.js, hardening.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-FIN-02 | Implemented (awaiting SDE-1 gate) | packages/contracts/tests/finance.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-FIN-03 | Designed | docs/product/04-requirements.md |
| NFR-FIN-04 | Designed | docs/product/04-requirements.md |
| NFR-FIN-05 | Implemented (awaiting SDE-1 gate) | apps/api/tests/integration/lending.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-FIN-06 | Implemented (awaiting SDE-1 gate) | packages/contracts/tests/contracts.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-FIN-07 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/hardening.test.js (fault injection); CI run 48679594306 (commit 761aa4a) |
| NFR-AUD-01 | Designed | docs/product/04-requirements.md |
| NFR-AUD-02 | Implemented (awaiting SDE-1 gate) | apps/api/tests/security/hardening.test.js; CI run 48679594306 (commit 761aa4a) |
| NFR-AUD-03 | Designed | docs/product/04-requirements.md |
| NFR-PERF-01 | Designed | docs/product/04-requirements.md |
| NFR-PERF-02 | Designed | docs/product/04-requirements.md |
| NFR-PERF-03 | Designed | docs/product/04-requirements.md |
| NFR-PERF-04 | Designed | docs/product/04-requirements.md |
| NFR-REL-01 | Designed | docs/product/04-requirements.md |
| NFR-REL-02 | Designed | docs/product/04-requirements.md |
| NFR-REL-03 | Designed | docs/product/04-requirements.md |
| NFR-DR-01 | Designed | docs/product/04-requirements.md |
| NFR-OBS-01 | Designed | docs/product/04-requirements.md |
| NFR-ML-01 | Designed | docs/product/04-requirements.md |
| NFR-ML-02 | Designed | docs/product/04-requirements.md |
| NFR-ML-03 | Designed | docs/product/04-requirements.md |
| NFR-ML-04 | Designed | docs/product/04-requirements.md |
| NFR-ML-05 | Designed | docs/product/04-requirements.md |
| NFR-ML-06 | Designed | docs/product/04-requirements.md |
| NFR-ML-07 | Designed | docs/product/04-requirements.md |
| NFR-ML-08 | Designed | docs/product/04-requirements.md |
| NFR-ML-09 | Designed | docs/product/04-requirements.md |
| NFR-ML-10 | Designed | docs/product/04-requirements.md |
| NFR-ML-11 | Designed | docs/product/04-requirements.md |
| NFR-MNT-01 | Implemented (awaiting SDE-1 gate) | scripts/quality/tests/architecture.test.js; ESLint in CI; CI run 48679594306 (commit 761aa4a) |
| NFR-ACC-01 | Implemented (awaiting SDE-1 gate) | apps/web/e2e/sde1-journey.spec.js (axe, SDE-1 screens only); CI run 48679594306 (commit 761aa4a) |
| NFR-PRIV-01 | Designed | docs/product/04-requirements.md |
| NFR-PORT-01 | Implemented (awaiting SDE-1 gate) | CI e2e job (compose up --build --wait); README run-from-clean; CI run 48679594306 (commit 761aa4a) |

## Open findings

| ID | Severity (S0-S3) | Summary | Owner | Decision |
|---|---|---|---|---|
| F-A.01 | S3 | `docs/blueprint/CredX-Phase-A-Blueprint.md` is a plain-text export. It has no Markdown headings, its tables are flattened to one cell per line, and its Mermaid diagrams are not in code fences. Later prompts that extract IDs or diagrams from it must read the text, not the table structure. | User | Open: re-export as Markdown, or accept as is |
| PA-F-01 | S1 | Invitation acceptance by an existing CredX user is unspecified; possible cross-tenant takeover (authentication.md) | User | Closed (round-2 audit 2026-12-09; residual gaps raised as PA-F-23) |
| PA-F-02 | S1 | No SDE-1 rule for which system roles ORG_OWNER and ORG_ADMIN may grant, or for self role changes (authorization.md) | User | Closed (round-2 audit 2026-12-09; revocation side raised as PA-F-22) |
| PA-F-03 | S1 | OpenAPI contract tests start at SDE-1 but the only validator (ajv, OD-17) is planned for SDE-2 | User | Closed (round-2 audit 2026-12-09) |
| PA-F-04 | S2 | Roadmap does not map capabilities C01–C30 to levels | User | Closed (round-2 audit 2026-12-09) |
| PA-F-05 | S2 | 02 capability coverage table differs from the 04 Capability column (16 differences) | User | Closed (round-2 audit 2026-12-09) |
| PA-F-06 | S2 | User-keyed rate limiter runs before authentication (08 middleware pipeline) | User | Closed (round-2 audit 2026-12-09) |
| PA-F-07 | S2 | No configuration variable catalogue for .env.example and the Zod config | User | Closed (round-2 audit 2026-12-09) |
| PA-F-08 | S2 | No SDE-1 web screen and route inventory | User | Closed (round-2 audit 2026-12-09) |
| PA-F-09 | S2 | PDF active-content byte scan limits not stated (object streams, escaped names) | User | Closed (round-2 audit 2026-12-09) |
| PA-F-10 | S2 | SDE-1 DTI cap is tested on the exact ratio before rounding: ratios in [999.99995, 1000) round to "1000.0000", outside the DtiResult pattern and NUMERIC(7,4); `capped` not required in OpenAPI (financial-data-architecture.md "Ratios") | User | Closed (round-3 audit 2026-12-09) |
| PA-F-11 | S2 | Log redaction does not cover borrower name or date of birth; body logging not ruled out | User | Closed (round-2 audit 2026-12-09) |
| PA-F-12 | S2 | Later-level stores without tables in 07 (DPD snapshots, batch progress, segments, review tasks) | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: 07 rows for dpd_snapshots, batch_runs, segment_assignments, review_tasks |
| PA-F-13 | S2 | Unrecorded level refinements: PII masking at SDE-1 versus NFR-SEC-04 SDE-2; reporting module SDE-1 | User | Closed (round-2 audit 2026-12-09) |
| PA-F-14 | S3 | 15 open decisions link to no ADR | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: every OD row states that the decision creates its ADR |
| PA-F-15 | S3 | outbox_events columns and index differ between 07 and 10 | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: 07 outbox_events row and index match 10 |
| PA-F-16 | S3 | user.password_reset missing from the audit event catalogue | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: user.password_reset (and user.reactivated) in the 02 catalogue |
| PA-F-17 | S3 | loan.booked mapped to two topics without stating dual publication | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: dual publication of loan.booked stated in 10 |
| PA-F-18 | S3 | No queue-specific failure modes or alerts: 10 of 12 queues (including consent.purge, portfolio.dpd, model.drift) are not named in observability or failure-mode documents | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: queue failure-mode table and queue alerts |
| PA-F-19 | S3 | Priya's role differs between 01 and J1; the CX-A.R01 failure path now calls her ORG_ADMIN in the journey where she is ORG_OWNER | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: ORG_ADMIN failure paths no longer name Priya |
| PA-F-20 | S3 | Blueprint plain-text export (same as F-A.01) | User | Open: owner decision (DECISIONS-PENDING item 17) |
| PA-F-21 | S3 | Master prompt deliverable list A1–A14 not in the repository; completeness judged by labels | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: A1 to A14 table in docs/README.md |
| PA-F-22 | S1 | Grant table covers only the role given: nothing stops an ORG_ADMIN demoting or deactivating an ORG_OWNER or ORG_ADMIN, and POST /users (creates an invitation with a role) is outside the grant rule (authorization.md "Granting system roles (SDE-1)"). Blocks CX-1.07 | User | Closed (round-3 audit 2026-12-09; check-order ambiguity raised as PA-F-26) |
| PA-F-23 | S2 | Invitation acceptance: no email-ownership proof at SDE-1 (inviter can create a global account for an email it does not own); 400-versus-401 reveals account existence to the token holder; from SDE-2 acceptance skips MFA (authentication.md) | User | Closed (round-3 audit 2026-12-09; new-user MFA gap raised as PA-F-28) |
| PA-F-24 | S2 | ORG_ADMIN may grant UNDERWRITER and SENIOR_UNDERWRITER to accounts it controls, so one person can hold maker and checker from SDE-2 (FR-UW-04); T-37 residual risk not accepted by an owner | User | Safest option implemented 2026-12-15 (ORG_ADMIN cannot grant SENIOR_UNDERWRITER); owner decision DECISIONS-PENDING item 16 |
| PA-F-25 | S3 | FR-IAM-12 missing from the 08 rows and the authorization.md Requirements line; rate-limit order test tagged NFR-SEC-09 (safe errors) | User | Closed (round-3 audit 2026-12-09) |
| AP-01 | S3 | Noted by the autopilot during CX-A.R05 (outside R05 and R06 scope): 08 labels POST /auth/logout-all "bearer" while OpenAPI says "session"; GET /borrowers/{id} lists NFR-SEC-04 in 08 but not in OpenAPI x-credx-requirements | Autopilot | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: 08 logout-all is "session"; OpenAPI GET /borrowers/{id} lists NFR-SEC-04 |
| PA-F-32 | S3 | CX-A.R07 left T-26 verification and level, the acceptance-session users columns and the R07 evidence file open | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: T-26 row, multi-tenancy.md, docs/evidence/phase-a/remediation/CX-A.R07-verification.txt |
| PA-F-33 | S2 | Platform permissions had no routes in 08 | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: /platform rows (SDE-2, Staff) in 08 |
| PA-F-34 | S2 | User-level session revocation under SDE-2 RLS was unspecified | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: 07 RLS item 7 (reviewed SECURITY DEFINER function) and multi-tenancy.md |
| PA-F-26 | S2 | Self role change or self-deactivation by an ORG_ADMIN: rules 4 and 8, FR-IAM-12 and 13 say 422, rule 7 gives 403; no check order stated (authorization.md "Granting system roles (SDE-1)") | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: authorization.md "Check order for member changes", OpenAPI, apps/api/tests/security/members.test.js |
| PA-F-27 | S1 | Deactivation revokes all of a global user's refresh tokens, so tenant A's deactivation ends the user's tenant-B sessions (02 C30 rule 5, 06 `revokeUserSessions(userId, tx)`, 07 refresh_tokens index, 08 and OpenAPI deactivate). Tenant-isolation gap; blocks CX-1.07 | User | Fixed, pending re-audit (CX-A.R07) |
| PA-F-28 | S2 | MFA at invitation acceptance (SDE-2) covers only existing users: a new user invited to an MFA-mandatory role gets a session; invited role not said to count; mfa_challenges has no invitation reference; OpenAPI names an undeclared 200 (authentication.md) | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit (documents only; MFA itself is SDE-2): acceptance MFA covers new users and the invited role, 202 declared, mfa_challenges.invitation_id |
| PA-F-29 | S2 | A deactivated membership can never be restored: "separate admin action" is undefined; re-inviting the email is accepted but acceptance always returns 409 (authentication.md, 08, OpenAPI) | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: POST /users/{id}/reactivate, authorization.md rule 9, members.test.js |
| PA-F-30 | S3 | 02 C09 and 03 J3 still say the document.process job id equals the document id; the design uses `doc_{documentId}_v{version}` | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: 02 and 03 use doc_{documentId}_v{version} |
| PA-F-31 | S3 | Text defects: T-37 residual risk missing a sentence break; 06 `deactivateMember(userId)` has no expected version though deactivate requires If-Match; 04 records no CX-A.R06 changes | User | Fixed 2026-12-15 (quality run Phase 1); pending the SDE-1 gate audit: T-37 sentence break, 06 signatures with expectedVersion, 04 CX-A.R06 changes |

## Accepted risks and known limitations

- **Accepted risks:** none yet.
- **Docs checker:** it does not verify `#anchor` targets, and checks only the first line (the diagram type) of each Mermaid block. See [scripts/docs/README.md](../scripts/docs/README.md).
