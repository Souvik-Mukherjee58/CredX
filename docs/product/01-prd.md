# 01 Product requirements document (A1)

This document sets out what CredX is, who it is for, and what each engineering level lets users do. It adds precision to sections 1 to 4 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md) and adds no scope.

**Related documents:**
- [02 Feature specification](02-feature-specification.md): one section per capability.
- [03 Roles and workflows](03-roles-and-workflows.md): personas, permissions and journeys.
- [04 Requirements](04-requirements.md): every FR and NFR ID.
- [Glossary](../glossary.md): domain terms.

## Vision

CredX takes a lender from borrower onboarding to an explainable, human-approved credit decision, then monitors the booked loan. Every decision can be traced back to the data, the policy version and the model version that produced it.

## Problem

Mid-size NBFCs and digital lenders underwrite with spreadsheets, manual statement reading and rules that live in analysts' heads. This causes four problems:
- **Slow turnaround:** days per application.
- **Inconsistent decisions.**
- **Weak audit trails.**
- **No early warning** once a loan is booked.

Large banks have in-house platforms; smaller lenders cannot build one.

## Target customers

All volumes are **planning assumptions** for capacity planning, taken from the blueprint. They are not market data.

| Segment | Primary need | Typical volume (planning assumption) |
|---|---|---|
| Mid-size NBFCs | Consistent underwriting, audit trail, portfolio early warning | 2,000–20,000 applications/month (planning assumption) |
| Digital lending startups | Fast assessment from bank statements, configurable policy | 5,000–50,000 applications/month (planning assumption) |
| Credit risk teams in larger lenders | Explainable scoring, model monitoring | Batch rescoring of 100k+ loans (planning assumption) |
| Underwriting operations | Case queues, maker-checker, conditions | 10–200 underwriters per tenant (planning assumption) |

## Personas summary

There are seven personas. Each maps to one system role:

| Persona | Role |
|---|---|
| Priya | ORG_ADMIN |
| Arjun | CREDIT_ANALYST |
| Meera | UNDERWRITER |
| Vikram | SENIOR_UNDERWRITER |
| Neha | RISK_MANAGER |
| Sanjay | AUDITOR |
| Platform Operator | PLATFORM_ADMIN |

Goals, pains, the permission matrix and the journeys are in [03 Roles and workflows](03-roles-and-workflows.md).

## Product principles

1. **Explainable.** Every recommendation carries reason codes in plain language. Policy and scorecard reasons come from SDE-2, model SHAP reasons from SDE-3 (FR-ASM-01, FR-ASM-02, NFR-ML-02).
2. **Human-decided.** Models and rules recommend; people decide. Every approval, conditional approval or rejection is a recorded human action. Straight-through approval exists only as a policy flag that is off by default and needs RISK_MANAGER approval (FR-UW-07, FR-UW-08).
3. **Tenant-isolated.** Isolation is enforced in four layers: token, repository, database and an automated test suite. A tenant can never read or write another tenant's data (FR-ORG-01, NFR-SEC-01).
4. **Auditable.** Every security-relevant and financial action writes an audit event in the same transaction. From SDE-2 these events are hash-chained, and any decision can be reconstructed from its dossier (FR-AUD-01, FR-AUD-02, FR-AUD-03, NFR-FIN-07).
5. **Consent-first.** No document processing, assessment or rescoring happens without a valid, purpose-bound consent. Revoking consent stops further processing (FR-CON-01, FR-CON-02, FR-CON-03).

## In scope

- **Capabilities:** the 30 core capabilities C01 to C30, delivered progressively across five levels (see [02 Feature specification](02-feature-specification.md) and Release slicing below).
- **Statements:** PDF bank statements with a text layer, plus CSV statement exports. Scanned image PDFs are detected and rejected with a clear message, because computer vision and OCR are excluded.
- **Repayments:** an indicative repayment schedule (EMI) at sanction, plus ingestion of actual repayment events from the LMS.

## Out of scope

This list is copied exactly from the blueprint. Each item is excluded.

| Out-of-scope item (blueprint text) | Status |
|---|---|
| Disbursement, collections execution, payment rails and core banking. CredX consumes these facts but does not perform them. | Excluded |
| Live credit bureau (CIBIL, Experian and others), Account Aggregator, eKYC or video-KYC integrations. Provider interfaces exist; real adapters need contracts and licences. | Excluded |
| OCR, image analysis, generative AI, LLMs and chat assistants. | Excluded |
| A borrower-facing app. CredX is used by lender staff; a borrower self-service portal is aspirational. | Excluded |
| Any claim of regulatory certification. | Excluded |

## Assumptions

Each assumption stays provisional until its open decision in [open-decisions.md](../decisions/open-decisions.md) is Decided.

| Assumption | Open decision |
|---|---|
| **Market:** India-first. INR, with paise as the minor unit; business time zone Asia/Kolkata. Controls are documented against the RBI Digital Lending Directions, the DPDP Act 2023 and the Account Aggregator framework, with no compliance claim. | OD-05 |
| **Product boundary:** CredX assesses, underwrites and monitors, and does not move money. Disbursement and repayment facts arrive from the lender's LMS by API or file. | OD-07 |
| **Data:** all ML training uses synthetic data generated in the repository, with documented assumptions. No real borrower data enters development or CI. | OD-08 |
| **Integrations:** there is no live credit-bureau or Account Aggregator integration. Only labelled sandbox fixtures exist, and only in dev and test. | OD-09 |
| **Python HTTP framework:** FastAPI (Proposed). | OD-01 |
| **PDF extraction library:** pdfplumber (Proposed). | OD-02 |
| **Kafka timing:** Kafka arrives at SDE-3 through a transactional outbox. | OD-03 |
| **Python Kafka client:** confluent-kafka (Proposed). | OD-04 |
| **Other proposed dependencies:** recharts, Playwright, k6, OpenTelemetry, prom-client, gitleaks, pip-audit and eslint-plugin-boundaries. Each stays unused until approved. | OD-06 |

## Constraints

**Mandated stack:**
- **Languages:** JavaScript for the API (Node.js, Express) and web app (React with Vite); Python for the intelligence service.
- **Data stores:** PostgreSQL as the system of record, MongoDB (including GridFS) for payloads, Redis with BullMQ for jobs, Kafka for events from SDE-3.
- **ML and NLP:** numpy, pandas, scikit-learn, xgboost, PyTorch, shap, spaCy, NLTK and Hugging Face Transformers, used only as discriminative classifiers.
- **Validation and frontend:** Zod on both sides; TanStack Query, react-router, react-hook-form and Tailwind CSS on the frontend.
- **Testing:** Jest, Supertest and Pytest.
- **Delivery:** Docker, Docker Compose, Kubernetes with kustomize, and GitHub Actions.

**Absolute restrictions:**
- No TypeScript: JavaScript only (.js and .jsx files), never .ts or .tsx files.
- No Next.js, no NestJS and no Redux.
- No generative AI, no LLMs, no RAG, no AI agents, no LangChain and no OpenAI or Anthropic APIs.
- No computer vision and no OCR; image-only PDFs are rejected.
- No live credit-bureau, Account Aggregator or KYC integrations.
- No compliance or certification claims.
- No real borrower data in development or CI.
- Never a final credit decision without a recorded human action (straight-through approval excepted only as the Staff-level flag in FR-UW-08, off by default).
- No new dependency without an approved row in the dependency register; a library outside the mandated stack is Proposed until its open decision is Decided.

## Success metrics

Every value below is a **target to validate**, not a claim.

| Metric | Target | How it is measured | Requirement |
|---|---|---|---|
| Statement upload to financial profile | Target: p95 under 2 minutes for a 12-month, 50-page statement | Difference between document upload and profile creation timestamps, from job records, over a benchmark run | NFR-PERF-02 |
| Application submitted to recommendation ready | Target: p95 under 5 minutes, excluding human time | Difference between SUBMITTED and ASSESSED timestamps in application_state_history | FR-APP-03 |
| Decisions with complete evidence (policy version, inputs, reasons) | Target: 100% | Audit integrity check plus a dossier completeness query over decided applications | FR-AUD-02, FR-AUD-03 |
| Cross-tenant data access incidents | Target: 0, verified by automated isolation tests | Isolation suite in CI on every build | NFR-SEC-01 |
| PD model discrimination on held-out time window (synthetic) | Reported honestly; no target is set before a baseline exists | Model evaluation report on the out-of-time test window | NFR-ML-09 |

## Release slicing

This is what a user can do once each level's gate has passed. Nothing here is built yet; every item has status Designed.

| Level | What users can do |
|---|---|
| SDE-1 | **Admins:** register an organization with its first owner, log in, invite users and assign system roles, define loan products. **Analysts:** create, search, update and soft-delete borrowers (PAN stored encrypted); create, edit (in DRAFT), submit and withdraw applications with full state history; upload statement PDFs or CSVs, which are stored and hashed but not yet processed. **Everyone:** use the EMI, amortization and DTI calculators and see a basic dashboard of applications by state. Tenant isolation is proven by an automated suite. |
| SDE-2 | **Analysts:** record and revoke consent, use the onboarding wizard, and have uploaded statements extracted, categorized and reconciled into a financial profile. **Risk managers:** publish versioned lending policies; assessments then run the policy and scorecard and produce reason codes. **Underwriters:** work a case queue; claim, decide, conditionally approve or override with justification, with maker-checker above the threshold; produce an indicative sanction offer. **Auditors:** view a decision dossier and verify the hash-chained audit trail. **Platform:** LMS booking and repayment events are ingested idempotently. **Everyone:** notifications, MFA for privileged roles, custom roles, CSV reports and a full dashboard. |
| SDE-3 | **Underwriters:** see a calibrated PD, risk grade and SHAP reason codes beside the policy reasons. **Risk managers:** monitor DPD and delinquency buckets daily; receive early-warning alerts (DPD rise, cash-flow deterioration, anomaly, PD migration); view risk segments, next-instalment miss predictions and 3-month cash-flow forecasts; simulate a draft policy and run batch reassessment; see model drift. Measured performance reports exist for the latency targets. |
| Staff | **Risk managers:** approve a model before it can serve, and optionally enable straight-through approval on a published policy. **Platform operators:** use time-boxed, audited break-glass access. **Platform:** retention rules delete raw documents on schedule; a restore drill has been run against RPO and RTO targets; tokens move to RS256 with key rotation. |
| Principal | **Risk and audit teams:** receive a fairness and model-validation report for each model. **Operators:** run the platform against SLOs with error budgets, with failure-injection results and exercised runbooks. **Stakeholders:** receive a production-readiness assessment that separates verified, partially verified, designed-only and aspirational capabilities. |

## Risks to the product

| # | Risk | Mitigation |
|---|---|---|
| 1 | Bank statement formats vary widely, so parse rates are low for unfamiliar banks. | Bank-specific templates plus a generic parser. Balance reconciliation is the correctness check, and unreconciled profiles cannot drive an APPROVE recommendation (NFR-FIN-04). The parse failure rate is tracked as a product metric. |
| 2 | Borrowers with only scanned statements cannot be assessed, because OCR is excluded. | NO_TEXT_LAYER rejection with a clear message, a CSV export path, and the rejection rate tracked as a product metric (FR-DOC-03, ADR-007). |
| 3 | Models trained on synthetic data do not reflect real borrower behaviour. | Model cards state this limitation (NFR-ML-11), no performance target is set before a baseline exists (NFR-ML-09), and a human makes every decision (FR-UW-07). |
| 4 | Automation bias: underwriters rubber-stamp recommendations. | Override and agreement rates are monitored, and sampled decisions are reviewed at Principal level. Overrides need a justification (FR-UW-05, ADR-009). |
| 5 | A cross-tenant data leak destroys customer trust. | Four isolation layers, 404 for foreign IDs, and an isolation suite on every CI build (NFR-SEC-01, FR-ORG-01). |
| 6 | Statements are doctored before upload. | Reconciliation, PDF metadata checks, anomaly flags and human review. Detection is stated as limited (FR-DOC-05, FR-PF-03). |
| 7 | Regulatory expectations are misread, or the product appears to claim compliance. | Controls are documented against the regulations without claims. A DPDP Act alignment document at Staff level lists gaps, and retention periods are confirmed with each tenant's legal advice (OD-05, NFR-PRIV-01). |
| 8 | A Python service outage blocks assessments. | Timeouts and circuit breaking. An assessment can complete as "policy only, model unavailable" and is flagged for review (ADR-006). |
| 9 | Scope grows faster than verified quality across 30 capabilities. | Level gates with evidence, no open S0 or S1 findings at a gate, and the next level's prompts are written only after the previous gate passes. |

## Related ADRs

- [ADR-0007](../adr/0007-text-layer-pdf-and-csv-only.md): Text-layer PDF and CSV only
- [ADR-0009](../adr/0009-humans-decide-models-recommend.md): Humans decide, models recommend
