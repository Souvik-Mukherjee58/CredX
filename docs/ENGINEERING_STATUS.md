# CredX Engineering Status

- **Current level:** Phase A (in progress)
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

## Requirement coverage

This table was populated by CX-A.02 from [product/04-requirements.md](product/04-requirements.md). Every ID starts as Designed. A later prompt changes a row only with evidence.

| ID | Status (Designed / Implemented / Verified) | Evidence |
|---|---|---|
| FR-IAM-01 | Designed | docs/product/04-requirements.md |
| FR-IAM-02 | Designed | docs/product/04-requirements.md |
| FR-IAM-03 | Designed | docs/product/04-requirements.md |
| FR-IAM-04 | Designed | docs/product/04-requirements.md |
| FR-IAM-05 | Designed | docs/product/04-requirements.md |
| FR-IAM-06 | Designed | docs/product/04-requirements.md |
| FR-IAM-07 | Designed | docs/product/04-requirements.md |
| FR-IAM-08 | Designed | docs/product/04-requirements.md |
| FR-IAM-09 | Designed | docs/product/04-requirements.md |
| FR-IAM-10 | Designed | docs/product/04-requirements.md |
| FR-IAM-11 | Designed | docs/product/04-requirements.md |
| FR-ORG-01 | Designed | docs/product/04-requirements.md |
| FR-ORG-02 | Designed | docs/product/04-requirements.md |
| FR-ORG-03 | Designed | docs/product/04-requirements.md |
| FR-ORG-04 | Designed | docs/product/04-requirements.md |
| FR-ORG-05 | Designed | docs/product/04-requirements.md |
| FR-ORG-06 | Designed | docs/product/04-requirements.md |
| FR-BOR-01 | Designed | docs/product/04-requirements.md |
| FR-BOR-02 | Designed | docs/product/04-requirements.md |
| FR-BOR-03 | Designed | docs/product/04-requirements.md |
| FR-BOR-04 | Designed | docs/product/04-requirements.md |
| FR-BOR-05 | Designed | docs/product/04-requirements.md |
| FR-CON-01 | Designed | docs/product/04-requirements.md |
| FR-CON-02 | Designed | docs/product/04-requirements.md |
| FR-CON-03 | Designed | docs/product/04-requirements.md |
| FR-DOC-01 | Designed | docs/product/04-requirements.md |
| FR-DOC-02 | Designed | docs/product/04-requirements.md |
| FR-DOC-03 | Designed | docs/product/04-requirements.md |
| FR-DOC-04 | Designed | docs/product/04-requirements.md |
| FR-DOC-05 | Designed | docs/product/04-requirements.md |
| FR-TXN-01 | Designed | docs/product/04-requirements.md |
| FR-TXN-02 | Designed | docs/product/04-requirements.md |
| FR-TXN-03 | Designed | docs/product/04-requirements.md |
| FR-FIN-01 | Designed | docs/product/04-requirements.md |
| FR-FIN-02 | Designed | docs/product/04-requirements.md |
| FR-FIN-03 | Designed | docs/product/04-requirements.md |
| FR-FIN-04 | Designed | docs/product/04-requirements.md |
| FR-FIN-05 | Designed | docs/product/04-requirements.md |
| FR-PRD-01 | Designed | docs/product/04-requirements.md |
| FR-POL-01 | Designed | docs/product/04-requirements.md |
| FR-POL-02 | Designed | docs/product/04-requirements.md |
| FR-POL-03 | Designed | docs/product/04-requirements.md |
| FR-ASM-01 | Designed | docs/product/04-requirements.md |
| FR-ASM-02 | Designed | docs/product/04-requirements.md |
| FR-ASM-03 | Designed | docs/product/04-requirements.md |
| FR-APP-01 | Designed | docs/product/04-requirements.md |
| FR-APP-02 | Designed | docs/product/04-requirements.md |
| FR-APP-03 | Designed | docs/product/04-requirements.md |
| FR-APP-04 | Designed | docs/product/04-requirements.md |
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
| FR-AUD-01 | Designed | docs/product/04-requirements.md |
| FR-AUD-02 | Designed | docs/product/04-requirements.md |
| FR-AUD-03 | Designed | docs/product/04-requirements.md |
| FR-NOT-01 | Designed | docs/product/04-requirements.md |
| FR-RPT-01 | Designed | docs/product/04-requirements.md |
| FR-RPT-02 | Designed | docs/product/04-requirements.md |
| FR-RPT-03 | Designed | docs/product/04-requirements.md |
| NFR-SEC-01 | Designed | docs/product/04-requirements.md |
| NFR-SEC-02 | Designed | docs/product/04-requirements.md |
| NFR-SEC-03 | Designed | docs/product/04-requirements.md |
| NFR-SEC-04 | Designed | docs/product/04-requirements.md |
| NFR-SEC-05 | Designed | docs/product/04-requirements.md |
| NFR-SEC-06 | Designed | docs/product/04-requirements.md |
| NFR-SEC-07 | Designed | docs/product/04-requirements.md |
| NFR-SEC-08 | Designed | docs/product/04-requirements.md |
| NFR-SEC-09 | Designed | docs/product/04-requirements.md |
| NFR-SEC-10 | Designed | docs/product/04-requirements.md |
| NFR-SEC-11 | Designed | docs/product/04-requirements.md |
| NFR-FIN-01 | Designed | docs/product/04-requirements.md |
| NFR-FIN-02 | Designed | docs/product/04-requirements.md |
| NFR-FIN-03 | Designed | docs/product/04-requirements.md |
| NFR-FIN-04 | Designed | docs/product/04-requirements.md |
| NFR-FIN-05 | Designed | docs/product/04-requirements.md |
| NFR-FIN-06 | Designed | docs/product/04-requirements.md |
| NFR-FIN-07 | Designed | docs/product/04-requirements.md |
| NFR-AUD-01 | Designed | docs/product/04-requirements.md |
| NFR-AUD-02 | Designed | docs/product/04-requirements.md |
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
| NFR-MNT-01 | Designed | docs/product/04-requirements.md |
| NFR-ACC-01 | Designed | docs/product/04-requirements.md |
| NFR-PRIV-01 | Designed | docs/product/04-requirements.md |
| NFR-PORT-01 | Designed | docs/product/04-requirements.md |

## Open findings

| ID | Severity (S0-S3) | Summary | Owner | Decision |
|---|---|---|---|---|
| F-A.01 | S3 | `docs/blueprint/CredX-Phase-A-Blueprint.md` is a plain-text export. It has no Markdown headings, its tables are flattened to one cell per line, and its Mermaid diagrams are not in code fences. Later prompts that extract IDs or diagrams from it must read the text, not the table structure. | User | Open: re-export as Markdown, or accept as is |

## Accepted risks and known limitations

- **Accepted risks:** none yet.
- **Docs checker:** it does not verify `#anchor` targets, and checks only the first line (the diagram type) of each Mermaid block. See [scripts/docs/README.md](../scripts/docs/README.md).
