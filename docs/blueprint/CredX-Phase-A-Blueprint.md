CredX — Phase A: Product & Architecture Blueprint

How to use this blueprint
This is Phase A of the CredX programme: it fixes what CredX is, how it is built and how each level is judged. It contains no implementation code. SDE-1 implementation prompts (Phase B) are written only after you approve this blueprint, and each later level only after the previous level's audit passes.
Claude Code prompts that put this blueprint into the repository: Phase A prompts
Status legend used throughout
Status
Meaning
Designed
Specified here; nothing built yet. Everything in this document starts here.
Implemented
Code exists, but its tests or gate evidence are incomplete.
Verified
Implemented, tested, and passed its level gate with recorded evidence.
Aspirational
A direction for later; not committed to any level.
Working assumptions to confirm before Phase B
• Market: India-first. Default currency INR (minor unit: paise), default business time zone Asia/Kolkata. Regulatory context: RBI Digital Lending Directions, the DPDP Act 2023 and the Account Aggregator framework. CredX documents its controls against these but claims no compliance.
• Product boundary: CredX assesses, underwrites and monitors. It does not move money. Disbursement and repayment facts arrive from the lender's loan management system (LMS) by API or file.
• Data: all ML training uses synthetic data generated in-repo, with its assumptions documented. No real borrower data enters development or CI.
• Integrations: no live credit-bureau or Account Aggregator integration. Both sit behind provider interfaces. Only clearly labelled sandbox fixtures exist for them, and those run only in dev and test.
• Stack additions: a few libraries outside the mandated stack are unavoidable, for example a PDF text extractor and a Python HTTP server. Each is listed in the dependency register (section 11) as proposed. None is used until you approve it.
1. Product requirements and scope
CredX is a multi-tenant B2B platform that takes a lender from borrower onboarding to an explainable, human-approved credit decision, then monitors the booked loan. Its core promise is that every decision can be traced back to the data, the policy version and the model version that produced it.
Problem
Mid-size NBFCs and digital lenders underwrite with spreadsheets, manual statement reading and rules that live in analysts' heads. The results are slow turnaround (days per application), inconsistent decisions, weak audit trails and no early warning once a loan is booked. Large banks have in-house platforms, but smaller lenders cannot build one.
Target customers
Segment
Primary need
Typical volume (planning assumption)
Mid-size NBFCs
Consistent underwriting, audit trail, portfolio early warning
2,000–20,000 applications/month
Digital lending startups
Fast assessment from bank statements, configurable policy
5,000–50,000 applications/month
Credit risk teams in larger lenders
Explainable scoring, model monitoring
Batch rescoring of 100k+ loans
Underwriting operations
Case queues, maker-checker, conditions
10–200 underwriters per tenant
Volumes are sizing assumptions for capacity planning, not market data.
User personas
Persona
Role in CredX
Goal
Pain today
Priya, Org Admin
ORG_ADMIN
Set up the organization, users, products and policies
Policy changes need engineering help
Arjun, Credit Analyst
CREDIT_ANALYST
Onboard borrowers, collect consented documents, prepare the assessment
Reading 12 months of statements by hand
Meera, Underwriter
UNDERWRITER
Decide applications in a queue with clear evidence
Evidence is scattered across email and spreadsheets
Vikram, Senior Underwriter
SENIOR_UNDERWRITER
Approve above-threshold cases (checker), handle overrides
No record of why a junior approved
Neha, Risk Manager
RISK_MANAGER
Tune policy, watch portfolio risk and model health
Learns about defaults after the fact
Sanjay, Auditor
AUDITOR
Reconstruct any decision months later
Cannot prove which rule version applied
Platform Operator
PLATFORM_ADMIN (CredX staff)
Onboard tenants, operate the platform
Must never need to read tenant borrower data
Core user journeys
1.  Tenant setup: Org Admin registers the organization, invites users, assigns roles, defines loan products and publishes a lending policy version.
2.  Application to decision: Analyst creates a borrower, records consent and uploads 6–12 months of bank statements. CredX extracts and categorizes transactions and builds a financial profile (income, expenses, cash flow, DTI). Analyst creates an application. CredX runs the policy, the scorecard and, from SDE-3, the PD model. The case lands in the underwriting queue. An underwriter reviews the evidence and the reason codes, then approves, conditionally approves, refers or rejects. Above the policy threshold, a senior underwriter must countersign.
3.  Booking and monitoring: the lender's LMS reports disbursement and repayments. CredX tracks days-past-due, rescoring and early-warning signals, and alerts the risk team.
4.  Audit: an auditor opens any decision and sees the inputs, policy version, model version, SHAP reason codes, every human action and the hash-chained audit trail.
In scope
• The 30 core capabilities in the master prompt, delivered progressively across five levels (section 12).
• PDF bank statements with a text layer, plus CSV statement exports. Scanned image PDFs are detected and rejected with a clear message, because computer vision and OCR are excluded.
• An indicative repayment schedule (EMI) at sanction, plus ingestion of actual repayment events from the LMS.
Out of scope
• Disbursement, collections execution, payment rails and core banking. CredX consumes these facts but does not perform them.
• Live credit bureau (CIBIL, Experian and others), Account Aggregator, eKYC or video-KYC integrations. Provider interfaces exist; real adapters need contracts and licences.
• OCR, image analysis, generative AI, LLMs and chat assistants.
• A borrower-facing app. CredX is used by lender staff; a borrower self-service portal is aspirational.
• Any claim of regulatory certification.
Success metrics (targets to validate, not claims)
Metric
Target
Measured from
Statement upload to financial profile
p95 under 2 minutes for a 12-month, 50-page statement
Job timestamps
Application submitted to recommendation ready
p95 under 5 minutes, excluding human time
Application state history
Decisions with complete evidence (policy version, inputs, reasons)
100%
Audit integrity check
Cross-tenant data access incidents
0, verified by automated isolation tests
Security test suite
PD model discrimination on held-out time window (synthetic)
Reported honestly; no target is set before a baseline exists
Model evaluation report
2. Product module breakdown
CredX has 16 backend domain modules inside one Express modular monolith, plus one Python intelligence service. Each module owns its tables and is the only code that writes them. Other modules call its service interface and never query its tables directly.
#
Module
Responsibility
Owns (system of record)
Introduced
1
identity
Sign-up, login, token issue and rotation, password policy, sessions
users, credentials, refresh_tokens
SDE-1
2
organizations
Tenant lifecycle, memberships, roles, permissions, org settings
organizations, memberships, roles, role_permissions
SDE-1 (custom roles SDE-2)
3
borrowers
Borrower identity, contact details, KYC identifiers (encrypted), employment
borrowers, borrower_identifiers
SDE-1
4
consents
Purpose-bound consent: capture, expiry, revocation, checks before processing
consents, consent_events
SDE-2
5
documents
Upload, file storage, document registry and processing status
documents (PG), files and extraction output (Mongo)
SDE-1 metadata, SDE-2 processing
6
transactions
Normalized bank transactions and statement accounts
bank_accounts, statement_periods, transactions
SDE-2
7
financial-analysis
Income, expense categories, cash flow, obligations, DTI, profile snapshots
financial_profiles (PG summary), analysis details (Mongo)
SDE-1 basic calcs, SDE-2 full
8
products
Loan products: amount, tenure and rate bounds, fees
loan_products
SDE-1
9
policies
Versioned lending policies and decision rules; publish and retire
policies, policy_versions
SDE-2
10
credit-assessment
Runs the policy, scorecard and model; eligibility and recommended limit
credit_assessments, assessment_reasons
SDE-2 (ML from SDE-3)
11
loan-applications
Application lifecycle and state machine
loan_applications, application_state_history
SDE-1
12
underwriting
Case queue, assignment, maker-checker, conditions, decisions, overrides
underwriting_cases, underwriting_decisions, decision_conditions
SDE-2
13
portfolio
Booked loans, schedules, repayment events, DPD, early-warning signals
loans, repayment_schedules, repayment_events, risk_signals
SDE-2 schedules, SDE-3 monitoring
14
models
Model registry, inference records, drift metrics (Node side)
model_versions, inference_records, model_metrics
SDE-3
15
notifications
In-app and email notifications, preferences
notifications
SDE-2
16
audit
Append-only, hash-chained audit trail; integrity verification
audit_events
SDE-1 basic, SDE-2 hash chain
—
reporting
Read models and exports over the other modules (no owned writes)
report_jobs (metadata only)
SDE-2
—
intelligence (Python)
PDF and CSV extraction, transaction NLP, feature engineering, training, inference, SHAP
model artifacts, training datasets
SDE-2 extraction, SDE-3 ML
Boundary rules
• A module exports a *.service.js facade from its index.js. Importing another module's repository or model is a lint error, enforced with eslint-plugin-boundaries (proposed in the dependency register) or a custom ESLint rule.
• A workflow that spans modules, such as submitting an application and triggering an assessment, is orchestrated by the module that owns the workflow (loan-applications). Side effects in other modules run through BullMQ jobs, and from SDE-3 through outbox events.
• reporting reads through other modules' read-only query services, or from SDE-3 through denormalized read tables it rebuilds from events. It never writes business data.
3. Functional requirements
Every requirement has a stable ID that implementation prompts, tests and gate evidence refer to. A test that verifies a requirement names its ID in the test title, for example it('FR-APP-04 rejects an illegal state transition').
ID
Requirement
Level
Identity and access


FR-IAM-01
Register an organization together with its first ORG_OWNER user in one database transaction
SDE-1
FR-IAM-02
Log in with email and password; issue a 15-minute access token and a rotating refresh token
SDE-1
FR-IAM-03
Detect refresh-token reuse and revoke the whole token family
SDE-1
FR-IAM-04
Lock the account after 5 failed logins in 15 minutes; record every attempt in the audit trail
SDE-1
FR-IAM-05
Invite users by email with a single-use, 72-hour invite token
SDE-1
FR-IAM-06
Log out (one session) and log out everywhere
SDE-1
FR-IAM-07
Enforce permission checks on every route through a declarative authorize('permission') middleware
SDE-1
FR-IAM-08
Custom roles per organization built from the fixed permission catalogue
SDE-2
FR-IAM-09
TOTP multi-factor authentication, mandatory for ORG_ADMIN and SENIOR_UNDERWRITER
SDE-2
Organizations and tenancy


FR-ORG-01
Every tenant-owned record carries organization_id; requests can only read or write their own tenant's records
SDE-1
FR-ORG-02
Org settings: legal name, registration identifiers, currency, business time zone, default policy
SDE-1
FR-ORG-03
Suspend or offboard an organization; suspended tenants cannot log in; offboarding follows the retention policy
SDE-2
FR-ORG-04
Platform admins manage tenants without default access to borrower data; break-glass access is time-boxed and audited
Staff
Borrowers and consent


FR-BOR-01
Create, view, update and soft-delete individual borrowers (sole proprietors at SDE-2)
SDE-1
FR-BOR-02
Store PAN encrypted with a blind index for duplicate detection within a tenant; never store a full Aadhaar number
SDE-1
FR-BOR-03
Search borrowers by name, phone or PAN (exact match via the blind index) with cursor pagination
SDE-1
FR-BOR-04
Guided onboarding wizard: identity, employment and income declaration, consent, documents
SDE-2
FR-CON-01
Record consent with purpose, data categories, validity period and capture method; consent is immutable once recorded
SDE-2
FR-CON-02
Block document processing and assessment when no valid consent exists for that purpose
SDE-2
FR-CON-03
Revoke consent; stop further processing and schedule purge of derived data per retention policy
SDE-2
Documents and statements


FR-DOC-01
Upload documents (PDF and CSV, at most 20 MB) linked to a borrower and optionally an application; store a SHA-256 hash; reject duplicates
SDE-1
FR-DOC-02
Track document status: UPLOADED, QUEUED, PROCESSING, PROCESSED, FAILED, REJECTED
SDE-1 (status only)
FR-DOC-03
Extract text from text-layer PDFs; detect and reject image-only PDFs with reason NO_TEXT_LAYER
SDE-2
FR-DOC-04
Classify document type (bank statement, salary slip, ITR, other) using conventional NLP
SDE-2
FR-DOC-05
Parse statement transactions with bank-specific templates plus a generic parser; reconcile opening balance + credits − debits = closing balance
SDE-2
FR-TXN-01
Normalize transactions: date, amount in minor units, direction, running balance, cleaned description, counterparty
SDE-2
FR-TXN-02
Categorize transactions (salary, EMI, rent, utilities, transfers, cash, bounce charges and others); store the category source (rule, model or manual)
SDE-2
FR-TXN-03
Let analysts recategorize a transaction; keep the original and log the change
SDE-2
Financial analysis


FR-FIN-01
Calculate EMI, total interest and the amortization schedule with a documented rounding policy
SDE-1
FR-FIN-02
Calculate DTI from declared income and obligations
SDE-1
FR-FIN-03
Build a financial profile from transactions: monthly income (median and volatility), expense by category, net cash flow, average and minimum balance, bounce count, existing EMIs, DTI
SDE-2
FR-FIN-04
Financial profiles are immutable snapshots; recomputation creates a new version linked to its inputs
SDE-2
Products, policies and assessment


FR-PRD-01
Define loan products: amount range, tenure range, rate range, fees, eligible borrower types
SDE-1
FR-POL-01
Define lending policies as versioned rule sets: knock-out rules, scorecard bands, limits, referral triggers
SDE-2
FR-POL-02
Publish a policy version (immutable from then on); applications record the exact version used
SDE-2
FR-POL-03
Simulate a draft policy against the last N assessments before publishing
SDE-3
FR-ASM-01
Run an assessment: knock-outs, scorecard, eligibility, recommended amount and tenure, reason codes
SDE-2
FR-ASM-02
Add model PD, risk grade and SHAP reason codes to the assessment; the model never decides alone
SDE-3
FR-ASM-03
Batch reassessment for a portfolio segment
SDE-3
Loan applications and underwriting


FR-APP-01
Create, read, update and list loan applications; edits allowed only in DRAFT
SDE-1
FR-APP-02
Enforce the application state machine (section 6); illegal transitions return 409
SDE-1
FR-APP-03
Record every state change with actor, timestamp, reason and previous state
SDE-1
FR-APP-04
Optimistic concurrency on state changes via a version column and If-Match
SDE-1
FR-UW-01
Create an underwriting case when an assessment completes; queue it by product and priority
SDE-2
FR-UW-02
Assign, claim and reassign cases; show evidence (profile, transactions, assessment, reasons, documents)
SDE-2
FR-UW-03
Decide: approve, conditionally approve (with conditions), refer, or reject (with reason codes)
SDE-2
FR-UW-04
Maker-checker: approvals above the policy threshold need a second, different user with SENIOR_UNDERWRITER
SDE-2
FR-UW-05
Override a policy or model recommendation only with a mandatory justification, flagged for review
SDE-2
FR-UW-06
Generate an indicative sanction offer with a repayment schedule on approval
SDE-2
Portfolio monitoring


FR-PF-01
Ingest booking and repayment events from the LMS via an idempotent API and CSV
SDE-2
FR-PF-02
Calculate DPD and delinquency buckets daily in the org's business time zone
SDE-3
FR-PF-03
Early-warning signals: DPD rise, cash-flow deterioration, anomaly score, PD migration; alert RISK_MANAGER
SDE-3
FR-PF-04
Risk segmentation of the portfolio with segment-level dashboards
SDE-3
Models and explainability


FR-ML-01
Register model versions with training data hash, feature list, metrics, approver and status
SDE-3
FR-ML-02
Store every inference: model version, feature vector hash, output, SHAP top reasons, latency
SDE-3
FR-ML-03
Monitor drift (PSI on features and score) and performance once outcomes mature
SDE-3
FR-ML-04
Model approval workflow: a model cannot serve until a RISK_MANAGER approves it
Staff
Audit, notifications and reporting


FR-AUD-01
Write an audit event for every security-relevant and financial action
SDE-1
FR-AUD-02
Hash-chain audit events per organization; provide an integrity verification endpoint
SDE-2
FR-AUD-03
Decision dossier: one view and export of everything behind a decision
SDE-2
FR-NOT-01
In-app notifications for case assignment, decisions, failed processing and alerts
SDE-2
FR-RPT-01
Dashboard: pipeline by state, approval rate, turnaround time, portfolio DPD
SDE-1 basic, SDE-2 full
FR-RPT-02
Asynchronous CSV report generation with download links that expire
SDE-2
4. Non-functional requirements
Each NFR has a measurable target and the level at which it is first verified. Targets are engineering goals. Any measurement reported against them must state the environment, the workload and its limitations.
ID
Category
Requirement and target
Verified at
NFR-SEC-01
Tenant isolation
Zero cross-tenant reads or writes. An automated suite tries every tenant-scoped endpoint with a token from another tenant and expects 404.
SDE-1
NFR-SEC-02
Secrets
No secret in the repository or images. Secrets come only from environment variables or Kubernetes Secrets, and gitleaks runs in CI.
SDE-1
NFR-SEC-03
Passwords and tokens
argon2id for passwords; refresh tokens stored only as SHA-256 hashes
SDE-1
NFR-SEC-04
PII
PAN, phone and account numbers encrypted with AES-256-GCM at field level; values masked in logs and API responses unless the caller has the pii:read permission
SDE-2
NFR-SEC-05
Dependencies
npm audit and pip-audit show no high or critical findings without a documented exception
SDE-2
NFR-FIN-01
Monetary precision
No floating-point money anywhere. Amounts are BIGINT minor units in the database, strings in JSON, and decimal.js inside calculations.
SDE-1
NFR-FIN-02
Rounding
One documented rounding policy (half-even for interest, last-instalment adjustment) used everywhere, with golden-file tests
SDE-1
NFR-FIN-03
Idempotency
Every financial or state-changing POST accepts an Idempotency-Key. A replay within 24 hours returns the original response without side effects.
SDE-2
NFR-FIN-04
Reconciliation
Statement balance reconciliation must pass, or the profile is flagged UNRECONCILED and cannot drive automatic recommendations
SDE-2
NFR-AUD-01
Auditability
Every decision is reproducible from stored inputs, policy version and model version. A replay test re-runs 100 stored assessments and matches them exactly.
SDE-3
NFR-PERF-01
API latency
Read endpoints p95 under 200 ms and writes p95 under 400 ms, at 50 requests per second per API pod (2 vCPU, 4 GB), with 100k applications in the database
SDE-3
NFR-PERF-02
Statement processing
A 12-month, 50-page statement is processed p95 under 2 minutes with 4 workers
SDE-3
NFR-PERF-03
Inference
Single PD inference including SHAP p95 under 300 ms
SDE-3
NFR-PERF-04
Batch
Rescore 100k loans in under 30 minutes
Staff
NFR-REL-01
Availability
99.5% monthly SLO for the API in the single-region deployment; 99.9% is the Principal-level target
Staff
NFR-REL-02
Jobs
No job is lost on a worker crash. Jobs are retried with backoff; after max attempts they go to a dead-letter queue with an alert.
SDE-2
NFR-REL-03
Events
At-least-once delivery with idempotent consumers; zero duplicate side effects under replay
SDE-3
NFR-DR-01
Recovery
RPO 15 minutes and RTO 4 hours, proven by a restore drill
Staff
NFR-OBS-01
Observability
Structured JSON logs with requestId, orgId and userId; RED metrics per route; traces across API, worker and Python
SDE-3
NFR-ML-01
Reproducibility
The same data hash, code commit and seed produce identical metrics (tolerance 1e-6)
SDE-3
NFR-ML-02
Explainability
Every model-influenced assessment stores its top 5 SHAP reason codes in plain language
SDE-3
NFR-ML-03
Fairness
Evaluate disparate impact and equal-opportunity gaps across available attributes before a model is approved; publish the results whatever they show
Principal
NFR-MNT-01
Maintainability
Lint clean, no module boundary violations, at least 80% line coverage on services, 100% on money and policy logic
SDE-1 (services)
NFR-ACC-01
Accessibility
WCAG 2.1 AA for core flows: keyboard navigation, labels, contrast; checked with axe in component tests
SDE-2
NFR-PRIV-01
Retention
Raw documents deleted 180 days after a final decision, unless the tenant's retention policy overrides it; derived data kept for 8 years for audit (configurable)
Staff
NFR-PORT-01
Reproducible environments
docker compose up gives a working stack from a clean clone in under 10 minutes
SDE-1
The retention periods in NFR-PRIV-01 are placeholders. They must be confirmed against each tenant's legal advice before Staff level.
5. System architecture
CredX runs as one Node.js modular monolith, deployed as two processes (API and worker), plus one internal Python service. Only the Node processes write to the databases. Python receives data, computes, and returns results, which keeps every write tenant-scoped and transactional in one place.
Read top to bottom: requests enter through the ingress, the API does synchronous work and enqueues jobs, and workers do slow work, calling Python for extraction and scoring.
Components
Component
Runs as
Scales by
Introduced
Web app
Static files served by nginx in a container
CDN or replicas (stateless)
SDE-1
API process
node src/server.js, Kubernetes Deployment
Replicas behind ingress; CPU and p95 latency
SDE-1
Worker process
node src/worker.js, separate Deployment, same image
Replicas per queue; queue depth
SDE-2 (SDE-1 has no jobs)
Intelligence service
FastAPI and uvicorn, Deployment, CPU-only
Replicas; request latency
SDE-2
PostgreSQL
Compose service in dev; StatefulSet or managed service in prod (Staff decision)
Vertical, then read replicas (Staff)
SDE-1
MongoDB
Compose service; replica set in prod
Replica set
SDE-1
Redis
Compose service; single primary with persistence (AOF)
Vertical
SDE-1 (rate limits), SDE-2 (BullMQ)
Kafka
Compose service (KRaft mode, no ZooKeeper); 3 brokers in prod
Partitions
SDE-3
Statement processing flow (SDE-2)
sequenceDiagram
    participant UI as Web app
    participant API as API process
    participant PG as PostgreSQL
    participant FS as Mongo GridFS
    participant Q as BullMQ (Redis)
    participant W as Worker
    participant PY as Intelligence service
    UI->>API: POST /borrowers/:id/documents (PDF)
    API->>PG: check consent (purpose: statement analysis)
    API->>FS: stream file, compute SHA-256
    API->>PG: tx: insert document(UPLOADED→QUEUED) + audit event
    API->>Q: add job document.process {documentId} (jobId = documentId)
    API-->>UI: 202 Accepted {documentId, status: QUEUED}
    W->>Q: take job
    W->>PG: status PROCESSING (guarded update)
    W->>FS: read file
    W->>PY: POST /v1/extract + /v1/classify-transactions
    PY-->>W: rows, categories, confidence, diagnostics
    W->>FS: write document_extractions payload
    W->>PG: tx: insert statement period + transactions, reconcile, status PROCESSED, audit
    W->>Q: add job profile.build {borrowerId}
    Note over W,PG: Failure: retry 3x with exponential backoff, then FAILED + DLQ + notification
The BullMQ job id equals the document id, so a duplicate enqueue is a no-op. The PROCESSING update is guarded (WHERE status = 'QUEUED'), so two workers cannot process the same document.
Deployment architecture
• Local: docker compose up starts web, api, worker, intelligence, postgres, mongo, redis and (from SDE-3) kafka. Volumes are named, so data survives restarts. npm run dev runs the API and web with hot reload against Compose data services.
• CI (GitHub Actions): lint, then unit tests, then integration tests against Compose services, then build images, then contract tests, then (SDE-2 onward) end-to-end tests. Images are tagged with the git SHA.
• Kubernetes: kustomize overlays for dev, staging and prod; separate Deployments for api, worker and intelligence; HPA on CPU (and on queue depth from Staff level); NetworkPolicies so only api and worker reach intelligence and the data stores; Secrets for credentials; readiness and liveness probes on /healthz (process) and /readyz (dependencies).
• Migrations: run as a Kubernetes Job before the Deployment rollout. They are expand-and-contract only, so the old and new versions run together safely.
Observability (summary)
SDE-1 has structured pino logs with request id, org id and user id, plus health endpoints. SDE-3 adds OpenTelemetry traces across API, BullMQ jobs, Kafka and Python (trace context passed in job data and message headers), Prometheus RED metrics per route, queue depth and age, consumer lag, and model latency. SLOs and alerting come at Staff level, error budgets at Principal level.
6. Domain model
The model centres on five aggregates: Borrower, LoanApplication, UnderwritingCase, Loan and PolicyVersion. Each aggregate is changed only through its owning service, inside one Postgres transaction that also writes its audit event (and its outbox event from SDE-3).
Aggregates and invariants
Aggregate
Root and children
Key invariants
Organization
organization, memberships, roles
At least one ORG_OWNER at all times. Currency and time zone cannot change after the first application.
Borrower
borrower, identifiers, consents (by reference)
PAN unique per tenant (blind index). Soft delete only. A borrower cannot be deleted while it has an active application or loan.
Document
document, extraction (Mongo)
Content hash unique per borrower. Status moves forward only, except FAILED → QUEUED on retry.
FinancialProfile
profile snapshot, input document ids
Immutable after creation. Records analysis version and reconciliation status.
PolicyVersion
policy, rules, bands
Immutable once PUBLISHED. Exactly one ACTIVE version per policy per product.
LoanApplication
application, state history
Amount and tenure within product bounds. Editable only in DRAFT. Transitions only along the state machine.
CreditAssessment
assessment, reasons
References exactly one profile snapshot, one policy version and at most one model version. Immutable.
UnderwritingCase
case, decisions, conditions
One open case per application. The approver of a maker-checker case must differ from the maker. Every decision has reason codes.
Loan
loan, schedule, repayment events
Created only from an APPROVED application with a booking event. Repayment events are append-only and idempotent on external_event_id.
Value objects
• Money: { amountMinor: BigInt, currency: 'INR' }. Arithmetic only through money.js helpers backed by decimal.js. Adding two currencies throws.
• Rate: an annual rate held as a decimal string with 6 places ('0.145000'), stored as NUMERIC(9,6).
• BusinessDate: an ISO date (YYYY-MM-DD) in the organization's time zone, used for due dates and DPD. All event times are timestamptz in UTC.
• ReasonCode: { code: 'HIGH_DTI', source: 'POLICY' | 'SCORECARD' | 'MODEL' | 'UNDERWRITER', text, weight }.
Loan application state machine
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SUBMITTED: submit (product bounds, consent valid)
    DRAFT --> WITHDRAWN: withdraw
    SUBMITTED --> IN_ASSESSMENT: assessment job started
    IN_ASSESSMENT --> ASSESSED: assessment complete
    IN_ASSESSMENT --> SUBMITTED: assessment failed (retryable)
    ASSESSED --> IN_UNDERWRITING: case created
    IN_UNDERWRITING --> PENDING_APPROVAL: maker approves above threshold
    IN_UNDERWRITING --> APPROVED: approve within authority
    IN_UNDERWRITING --> CONDITIONALLY_APPROVED: approve with conditions
    IN_UNDERWRITING --> REJECTED: reject with reasons
    PENDING_APPROVAL --> APPROVED: checker approves
    PENDING_APPROVAL --> IN_UNDERWRITING: checker returns
    CONDITIONALLY_APPROVED --> APPROVED: all conditions met
    CONDITIONALLY_APPROVED --> EXPIRED: conditions not met in time
    APPROVED --> BOOKED: LMS booking event
    APPROVED --> EXPIRED: offer validity lapsed
    SUBMITTED --> WITHDRAWN
    ASSESSED --> WITHDRAWN
    IN_UNDERWRITING --> WITHDRAWN
    REJECTED --> [*]
    WITHDRAWN --> [*]
    EXPIRED --> [*]
    BOOKED --> [*]
SDE-1 implements DRAFT, SUBMITTED and WITHDRAWN only, with the transition table built so later states are added without a rewrite. The table lives in one file, loan-applications/application.state-machine.js. It is the single source used by the service, the API (allowed actions per state) and the frontend (which buttons to show).
Decision authority
Models and rules recommend; people decide.
• Knock-out rules (no valid consent, age outside product limits, an unreconciled profile) block submission or force a referral. They never produce a final rejection without a human action.
• Scorecard and model output produce a recommendation (APPROVE, REFER or DECLINE), a risk grade and reason codes.
• Underwriter decision is always a recorded human action. Straight-through approval is a policy flag that is off by default and cannot be enabled without a published policy version and RISK_MANAGER approval (Staff level).
7. Database architecture
PostgreSQL is the system of record for every fact a decision depends on. MongoDB holds large or variably shaped payloads that Postgres rows point to. Redis holds only data that can be rebuilt. Each entity is owned by exactly one store; the other stores hold only references.
Ownership map
Entity
Owner store
Copies elsewhere
Consistency rule
Users, memberships, roles
Postgres
Permission set cached in Redis (TTL 5 min)
Cache key includes role_version; any role change bumps it
Borrowers, consents
Postgres
None
Strong (single transaction)
Document record (status, links, hash, consent)
Postgres documents
None
Strong
Document file bytes and file-level metadata
Mongo GridFS files and chunks
documents.storage_ref
File written first, then the PG row in a transaction. A nightly sweeper deletes orphan files older than 24 hours.
Extraction output (pages, raw lines, parser diagnostics)
Mongo document_extractions
documents.extraction_ref
Written by the processing job before the PG status moves to PROCESSED
Normalized transactions
Postgres transactions
None
Inserted in one transaction per statement period, idempotent on (document_id, line_no)
Financial profile summary
Postgres financial_profiles
None
Immutable snapshot
Detailed analysis (monthly series, category breakdowns)
Mongo financial_analyses
financial_profiles.analysis_ref
Written before the PG snapshot; the snapshot stores its hash
Policies, applications, assessments, cases, loans, schedules, repayments
Postgres
None
Strong
Audit events
Postgres audit_events (append-only)
None
Same transaction as the change it records
Model artifacts
Versioned volume (/models/{name}/{version}) with SHA-256
model_versions.artifact_sha256
Service refuses to load an artifact whose hash does not match
Rate limits, idempotency locks, job queues
Redis
None
Can be lost; the idempotency source of truth is in PG
PostgreSQL conventions
• Primary keys are UUIDv7 (time-ordered), generated in the application.
• Every tenant table has organization_id UUID NOT NULL, a composite unique key (organization_id, id), and composite foreign keys (organization_id, x_id). The database itself therefore makes it impossible to link a borrower from tenant A to an application in tenant B.
• Row Level Security is added at SDE-2 as a second line of defence. The app role runs SET LOCAL app.org_id = $1 per transaction, and every tenant table has the policy organization_id = current_setting('app.org_id')::uuid. The migration role bypasses RLS; the app role cannot.
• Money is BIGINT minor units plus currency CHAR(3), with CHECK (amount_minor >= 0) where appropriate. Rates are NUMERIC(9,6).
• Business dates are DATE; instants are TIMESTAMPTZ. Every table has created_at; mutable tables also have updated_at and version INT.
• Status columns are TEXT with CHECK constraints, which are simpler to migrate than PG enums.
• Migrations use knex, forward-only in production. Each migration has a down script used only in development, and is tested in CI against an empty database and the previous release's schema.
• audit_events, repayment_events, application_state_history, consent_events and inference_records are append-only. A trigger raises an error on UPDATE or DELETE.
Core tables
Table
Key columns
Notable constraints and indexes
Level
organizations
id, name, slug, currency, time_zone, status
slug unique
SDE-1
users
id, email (citext), password_hash, status, failed_login_count, locked_until
email unique
SDE-1
memberships
organization_id, user_id, role_id, status
unique (organization_id, user_id)
SDE-1
roles, role_permissions
organization_id (null = system role), name, permission
unique (organization_id, name)
SDE-1
refresh_tokens
id, user_id, family_id, token_hash, expires_at, revoked_at, replaced_by
index (family_id)
SDE-1
borrowers
organization_id, id, type, full_name, dob, phone_enc, pan_enc, pan_bidx, employment_type, status, deleted_at
partial unique (organization_id, pan_bidx) where deleted_at is null
SDE-1
loan_products
organization_id, id, code, min/max amount_minor, min/max tenure_months, min/max rate, status
unique (organization_id, code)
SDE-1
loan_applications
organization_id, id, borrower_id, product_id, reference_no, amount_minor, currency, tenure_months, purpose, status, version, policy_version_id, submitted_at
unique (organization_id, reference_no); index (organization_id, status, created_at)
SDE-1
application_state_history
organization_id, application_id, from_status, to_status, actor_id, reason, at
append-only
SDE-1
documents
organization_id, id, borrower_id, application_id, type, status, sha256, size_bytes, storage_ref, extraction_ref, consent_id, failure_reason
unique (organization_id, borrower_id, sha256)
SDE-1
audit_events
organization_id, id, seq, actor_id, action, entity_type, entity_id, before, after (jsonb, PII-redacted), request_id, prev_hash, hash, at
unique (organization_id, seq)
SDE-1 (hash SDE-2)
idempotency_keys
organization_id, key, request_hash, response_status, response_body, expires_at
primary key (organization_id, key)
SDE-2
consents, consent_events
organization_id, borrower_id, purpose, data_categories, valid_from, valid_to, status
index (borrower_id, purpose, status)
SDE-2
bank_accounts, statement_periods
account_no_enc, bank_code, period_start, period_end, opening/closing balance, reconciled
unique (document_id)
SDE-2
transactions
organization_id, id, statement_period_id, line_no, txn_date, amount_minor, direction, balance_minor, description_clean, counterparty, category, category_source, category_confidence
unique (statement_period_id, line_no); index (organization_id, borrower_id, txn_date)
SDE-2
financial_profiles
organization_id, id, borrower_id, version, as_of, monthly_income_median_minor, income_cv, monthly_obligations_minor, dti, avg_balance_minor, bounce_count, reconciled, analysis_ref, analysis_sha256, input_document_ids
unique (borrower_id, version)
SDE-2
policies, policy_versions
product_id, version, status, rules (jsonb, validated against a schema), published_by, published_at
one ACTIVE per policy (partial unique)
SDE-2
credit_assessments, assessment_reasons
application_id, profile_id, policy_version_id, model_version_id, score, pd, risk_grade, recommendation, recommended_amount_minor
immutable
SDE-2
underwriting_cases, underwriting_decisions, decision_conditions
application_id, assignee_id, status, decision, decided_by, checker_id, justification
CHECK (checker_id <> decided_by); one open case per application
SDE-2
loans, repayment_schedules, repayment_events
loan_id, instalment_no, due_date, principal_minor, interest_minor, external_event_id, paid_amount_minor, paid_on
unique (loan_id, external_event_id)
SDE-2
risk_signals
loan_id, signal_type, severity, value, detected_on, acknowledged_by
index (organization_id, severity, detected_on)
SDE-3
model_versions, inference_records, model_metrics
name, version, artifact_sha256, training_data_sha256, git_commit, metrics (jsonb), status, approved_by
unique (name, version)
SDE-3
outbox_events
id, aggregate_type, aggregate_id, event_type, schema_version, payload, created_at, published_at
index (published_at) where published_at is null
SDE-3
MongoDB collections
Collection
Contents
Indexes and validation
GridFS files and chunks
Uploaded document bytes; metadata: { organizationId, documentId, contentType, sha256, pageCount, hasTextLayer }
index metadata.organizationId + metadata.documentId
document_extractions
{ organizationId, documentId, parser, parserVersion, pages: [{ no, text }], rows: [...], diagnostics, createdAt }
$jsonSchema validator; unique (organizationId, documentId, parserVersion)
financial_analyses
Monthly income and expense series, category breakdowns, detected recurring obligations, analysis version
$jsonSchema; unique (organizationId, borrowerId, profileVersion)
Every Mongo query goes through a repository that injects organizationId and refuses to run without it. This is the Mongo equivalent of RLS.
Redis keyspace
Pattern
Purpose
TTL
rl:{route}:{ip or user}
Rate-limit counters
Window length
perm:{orgId}:{userId}:{roleVersion}
Cached permission set
5 min
cache:policy:{policyVersionId}
Parsed published policy (immutable, so safe to cache)
1 h
lock:idem:{orgId}:{key}
In-flight idempotency lock (the stored result lives in PG)
30 s
bull:{queue}:*
BullMQ queues
Managed by BullMQ
Redis runs with maxmemory-policy noeviction, because BullMQ requires it. Caches therefore use explicit TTLs, never eviction.
Entity relationships
erDiagram
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ MEMBERSHIPS : holds
    ROLES ||--o{ MEMBERSHIPS : grants
    ORGANIZATIONS ||--o{ BORROWERS : owns
    ORGANIZATIONS ||--o{ LOAN_PRODUCTS : offers
    LOAN_PRODUCTS ||--o{ POLICY_VERSIONS : governed_by
    BORROWERS ||--o{ CONSENTS : grants
    BORROWERS ||--o{ DOCUMENTS : uploads
    DOCUMENTS ||--o| STATEMENT_PERIODS : yields
    STATEMENT_PERIODS ||--o{ TRANSACTIONS : contains
    BORROWERS ||--o{ FINANCIAL_PROFILES : summarised_by
    BORROWERS ||--o{ LOAN_APPLICATIONS : applies
    LOAN_PRODUCTS ||--o{ LOAN_APPLICATIONS : for
    LOAN_APPLICATIONS ||--o{ APPLICATION_STATE_HISTORY : records
    LOAN_APPLICATIONS ||--o{ CREDIT_ASSESSMENTS : assessed_by
    FINANCIAL_PROFILES ||--o{ CREDIT_ASSESSMENTS : input_to
    POLICY_VERSIONS ||--o{ CREDIT_ASSESSMENTS : applied_in
    MODEL_VERSIONS ||--o{ CREDIT_ASSESSMENTS : scored_by
    LOAN_APPLICATIONS ||--o| UNDERWRITING_CASES : reviewed_in
    UNDERWRITING_CASES ||--o{ UNDERWRITING_DECISIONS : decided_by
    LOAN_APPLICATIONS ||--o| LOANS : becomes
    LOANS ||--o{ REPAYMENT_SCHEDULES : scheduled
    LOANS ||--o{ REPAYMENT_EVENTS : repaid_by
    LOANS ||--o{ RISK_SIGNALS : flagged_by
    ORGANIZATIONS ||--o{ AUDIT_EVENTS : logs
8. API architecture
CredX exposes one versioned REST API under /api/v1. The API uses one response envelope and one error model, and request and response contracts are defined as Zod schemas shared by the frontend and backend. The tenant comes from the access token, never from the URL or the request body.
Request pipeline (Express middleware order)
1.  requestId: accept a valid inbound X-Request-Id or generate a UUIDv7, and echo it in the response.
2.  helmet, CORS (allow-list from config), body size limit of 1 MB for JSON (uploads go through their own route with a 20 MB limit).
3.  httpLogger: pino-http with PII redaction paths.
4.  rateLimit: Redis-backed. 10 requests per minute per IP on auth routes; 300 requests per minute per user elsewhere.
5.  authenticate: verify the access JWT and attach req.auth = { userId, orgId, roleIds, roleVersion }.
6.  tenantContext: load the membership, reject suspended tenants, open an AsyncLocalStorage context { orgId, userId, requestId } that repositories and loggers read.
7.  authorize('applications:create'): check permissions per route.
8.  validate({ params, query, body }): Zod parse; unknown keys rejected (.strict()).
9.  idempotency (SDE-2): on POST routes that create or change financial state.
10.  Controller → service → repository → model.
11.  errorHandler: map domain errors to HTTP codes; never leak stack traces or SQL.
Layer responsibilities
Layer
Does
Must not
Route
Path, method, middleware chain
Contain logic
Controller
Read the validated input, call one service method, shape the HTTP response
Touch the database, hold business rules
Service
Business rules, transactions, orchestration, audit writes
Know about req/res or HTTP codes
Repository
SQL or Mongo queries, tenant scoping, row-to-model mapping
Contain business rules
Model
Domain shape, invariants, value-object conversion (Money, BusinessDate)
Perform I/O
Response contract
{ "data": { "id": "0190f6...", "amount": { "amountMinor": "50000000", "currency": "INR" } },
  "meta": { "requestId": "0190f6..." } }
Lists return { "data": [...], "meta": { "nextCursor": "...", "limit": 25 } }. Pagination is cursor-based on (created_at, id), never offset-based. Money is always an object with amountMinor as a string, because JavaScript numbers lose precision above 2^53.
{ "error": { "code": "INVALID_STATE_TRANSITION", "message": "Application is SUBMITTED; only DRAFT can be edited.",
  "details": [], "requestId": "0190f6..." } }
HTTP
Error codes
400
VALIDATION_FAILED (details list each field path and message)
401
UNAUTHENTICATED, TOKEN_EXPIRED
403
FORBIDDEN (the user is in the tenant but lacks the permission)
404
NOT_FOUND, also returned for other tenants' resources so their existence is not revealed
409
CONFLICT, INVALID_STATE_TRANSITION, VERSION_MISMATCH, DUPLICATE
412
PRECONDITION_FAILED (If-Match missing on a state change)
422
BUSINESS_RULE_VIOLATION (for example amount outside product bounds, consent missing)
429
RATE_LIMITED, with Retry-After
500
INTERNAL_ERROR (logged with the request id; generic message)
Endpoint catalogue
Method and path
Permission
Level
POST /auth/register-organization
public, rate-limited
SDE-1
POST /auth/login, /auth/refresh, /auth/logout, /auth/logout-all
public or session
SDE-1
POST /auth/invitations, POST /auth/invitations/:token/accept
users:invite / public
SDE-1
GET, PATCH /organizations/current
org:read / org:update
SDE-1
GET, POST /users; PATCH /users/:id/role; POST /users/:id/deactivate
users:read / users:manage
SDE-1
GET, POST /borrowers; GET, PATCH, DELETE /borrowers/:id
borrowers:read / borrowers:write
SDE-1
GET, POST /loan-products; PATCH /loan-products/:id
products:read / products:manage
SDE-1
GET, POST /loan-applications; GET, PATCH /loan-applications/:id
applications:read / applications:write
SDE-1
POST /loan-applications/:id/actions/{submit,withdraw}
applications:submit
SDE-1
GET /loan-applications/:id/history
applications:read
SDE-1
POST /borrowers/:id/documents (multipart); GET /documents/:id; GET /documents/:id/content
documents:write / documents:read
SDE-1
POST /calculations/emi, /calculations/dti (stateless)
calculations:use
SDE-1
GET /dashboard/summary
dashboard:read
SDE-1
POST /borrowers/:id/consents; POST /consents/:id/revoke
consents:manage
SDE-2
POST /documents/:id/actions/reprocess; GET /documents/:id/transactions
documents:write / documents:read
SDE-2
PATCH /transactions/:id/category
transactions:recategorize
SDE-2
POST /borrowers/:id/financial-profiles; GET /financial-profiles/:id
profiles:create / profiles:read
SDE-2
CRUD /policies; POST /policies/:id/versions/:v/actions/publish
policies:manage / policies:publish
SDE-2
POST /loan-applications/:id/assessments; GET /assessments/:id
assessments:run / assessments:read
SDE-2
GET /underwriting/cases?queue=; POST /underwriting/cases/:id/actions/{claim,assign,decide,approve-as-checker,return}
underwriting:*
SDE-2
GET /loan-applications/:id/dossier
audit:read
SDE-2
POST /integrations/lms/events (HMAC-signed, idempotent)
integration key
SDE-2
GET /audit-events; GET /audit-events/verify
audit:read
SDE-2
POST /reports; GET /reports/:id
reports:create / reports:read
SDE-2
GET /portfolio/loans, /portfolio/signals, /portfolio/segments
portfolio:read
SDE-3
GET /models, /models/:id/metrics; POST /models/:id/actions/approve
models:read / models:approve
SDE-3 / Staff
State changes are expressed as POST .../actions/{verb} rather than a PATCH on status. This keeps each transition explicit, permissioned and auditable.
Internal API (Node to Python, SDE-2 onward)
The Python intelligence service is reachable only inside the cluster network, through a Kubernetes NetworkPolicy. Calls are authenticated with a shared service token rotated through Kubernetes Secrets (mTLS is evaluated at Staff level). Endpoints: POST /v1/extract, POST /v1/classify-transactions, POST /v1/features, POST /v1/score (SDE-3), GET /v1/models, GET /healthz. Contracts are JSON Schema files in contracts/, and Jest and Pytest both validate against them (contract tests).
9. ML and NLP architecture
ML in CredX produces calibrated probabilities and reason codes that inform a human underwriter. It never replaces one. Every model starts with a simple, interpretable baseline. A more complex model (XGBoost, PyTorch) is adopted only if it beats that baseline on a held-out time window by a margin recorded in the model card.
Data
• Synthetic generator (intelligence/credx_ml/synth/): simulates borrowers, 24 months of transactions, loan terms and repayment outcomes from documented causal assumptions. For example, default hazard rises with DTI, income volatility and bounce frequency, plus noise and unobserved factors. Seeded and versioned; the dataset hash goes into the model card.
• Labels: default = 90+ DPD within 12 months of booking (configurable). Only loans with a full 12-month outcome window are labelled; younger loans are excluded rather than treated as non-defaults.
• Splits: out-of-time by booking month. Train on months 1–12, validate on 13–15, test on 16–18. A random split is reported only as a contrast and never used for selection.
• Leakage controls: features are computed only from data timestamped before the application's submitted_at. A Pytest check fails the pipeline if any feature's source timestamp is later than the cut-off.
• Limitation stated up front: metrics on synthetic data show the pipeline works. They do not show real-world predictive power, and the model card says so.
Features (version-controlled feature definitions)
Group
Examples
Source
Income
Median monthly credits labelled salary or business, coefficient of variation, months with income
transactions
Expense
Essential and discretionary ratio, rent, utilities
transactions
Obligations
Detected recurring EMIs, declared obligations, DTI
transactions, application
Liquidity
Average and minimum end-of-day balance, days below a threshold
transactions
Stress
Bounce or return charges, cash-withdrawal share, gambling-category share
transactions
Application
Amount relative to income, tenure, product
application
Behavioural (monitoring)
DPD history, part-payments, payment-date drift
repayment_events
Age, gender, religion, caste, location below state level and marital status are never model features. Where the synthetic data carries them, they are used only for fairness evaluation.
Models
Capability
Baseline
Candidate
Key metrics
Level
Credit scorecard
Rules plus points scorecard in Node (policy-driven)
—
Approval rate, bad rate by band
SDE-2
Probability of default
Logistic regression on weight-of-evidence bins
XGBoost with monotone constraints
ROC-AUC, KS, Brier, calibration slope and intercept, PR-AUC
SDE-3
Calibration
Platt scaling
Isotonic (if validation set is large enough)
Reliability curve, expected calibration error
SDE-3
Repayment behaviour (next-instalment miss)
Logistic regression on behavioural features
XGBoost
ROC-AUC, recall at a fixed alert budget
SDE-3
Risk segmentation
Rule-based grades from PD bands
K-means on scaled features, k chosen by silhouette and business review
Segment stability, bad-rate separation
SDE-3
Anomaly detection
Robust z-scores on cash flow
Isolation Forest
Precision on injected synthetic anomalies
SDE-3
Cash-flow forecast (3 months)
Seasonal naive and moving average
PyTorch LSTM or small MLP
MAE and MAPE against baseline
SDE-3 (PyTorch only if it wins)
NLP (conventional, no generative models)
Task
Approach
Library
Text cleaning of transaction descriptions
Normalize case, strip reference numbers and UPI handles, expand bank abbreviations
spaCy tokenizer, NLTK, regex
Counterparty extraction
Rule patterns plus a spaCy EntityRuler for known merchants and employers
spaCy
Transaction categorization
Rules first (high precision), then TF-IDF with logistic regression; below a confidence threshold the result is UNCATEGORIZED for analyst review
scikit-learn
Categorization candidate
Fine-tuned DistilBERT-class discriminative classifier, adopted only if macro-F1 beats TF-IDF by at least 3 points and p95 latency stays under 50 ms per batch of 100
Hugging Face Transformers, PyTorch
Document classification
Keyword features plus TF-IDF and linear SVM over extracted text
scikit-learn
Statement parsing
Bank-specific table templates plus a generic column-inference parser; balance reconciliation is the correctness check
pdfplumber (proposed)
Labelled categorization data comes from the synthetic generator plus analyst recategorizations (FR-TXN-03). Those corrections feed a retraining dataset with provenance.
Lifecycle
1.  Train (make train MODEL=pd): pulls a versioned dataset, records the git commit, data hash, seed and library versions, and writes the artifact plus a model card (purpose, data, metrics, calibration, fairness, limitations).
2.  Register: a model_versions row with status CANDIDATE.
3.  Validate: an independent evaluation job on the test window, plus champion-challenger comparison and fairness report.
4.  Approve: a RISK_MANAGER moves it to APPROVED (Staff level). Before Staff, approval is a documented manual step.
5.  Serve: the Python service loads only APPROVED artifacts with matching hashes, and every response carries the model version.
6.  Monitor: daily PSI on the top 10 features and the score. Performance is tracked as outcomes mature. Breaching a threshold (PSI above 0.25) raises an alert and a review task, never an automatic retrain.
Explainability
SHAP TreeExplainer (or LinearExplainer for the baseline) computes per-prediction contributions. The top 5 adverse contributions map to plain-language reason codes through a versioned dictionary, for example HIGH_DTI becomes "Existing EMIs take a high share of monthly income." The underwriter sees them beside the policy reasons, and the dossier stores them with the inference record.
10. Security architecture
Tenant isolation is enforced at four independent layers, so a single bug in one layer cannot leak data across tenants. The other main controls are short-lived tokens, field-level PII encryption and an append-only audit trail.
Authentication
• Passwords are hashed with argon2id (memory 19 MiB, iterations 2, parallelism 1, per OWASP guidance). The policy is at least 12 characters plus a breached-password check against a bundled top-100k list (no external call).
• Access tokens are JWTs signed with HS256 at SDE-1 and moved to RS256 with a kid and key rotation at Staff level. Lifetime is 15 minutes. Claims: sub, org, rv (role version), jti. The token is kept in memory on the client, never in localStorage.
• Refresh tokens are 256-bit random values in an httpOnly; Secure; SameSite=Strict; Path=/api/v1/auth cookie, stored hashed and rotated on every use. Reusing a rotated token revokes its whole family (FR-IAM-03). Lifetime is 7 days sliding, with a 30-day absolute maximum.
• CSRF: refresh and logout require both the SameSite cookie and a custom X-CSRF header. All other routes use bearer tokens, which browsers do not attach automatically.
• MFA uses TOTP at SDE-2, mandatory for privileged roles.
Authorization (RBAC)
System role
Key permissions
ORG_OWNER
Everything in the tenant, including billing and ownership transfer
ORG_ADMIN
users:manage, org:update, products:manage, policies:manage (publish requires RISK_MANAGER)
CREDIT_ANALYST
borrowers:write, consents:manage, documents:write, applications:write, applications:submit, profiles:create
UNDERWRITER
underwriting:claim, underwriting:decide (within authority limit), assessments:read
SENIOR_UNDERWRITER
All UNDERWRITER permissions plus underwriting:approve-as-checker and a higher authority limit
RISK_MANAGER
policies:publish, portfolio:read, models:approve, reports:create
AUDITOR
Read-only on everything, including audit:read and dossiers; no PII unmasking unless granted pii:read
PLATFORM_ADMIN
Tenant lifecycle only. No tenant data permissions; break-glass is time-boxed and audited (Staff level).
Permissions are strings in one catalogue file. Roles map to permissions in the database. Authority limits (maximum approvable amount) are role attributes checked in the underwriting service, not in middleware, because they depend on the case.
Tenant isolation layers
1.  Token: orgId comes only from the verified token. Any organizationId in a request body is rejected by validation.
2.  Repository: every tenant repository method takes its tenant from AsyncLocalStorage and adds WHERE organization_id = $org. A unit test scans repositories for queries missing the scope.
3.  Database: composite foreign keys make cross-tenant links impossible, and RLS (SDE-2) blocks cross-tenant reads even if a query forgets the filter.
4.  Test: the isolation suite (NFR-SEC-01) runs on every CI build.
Data protection
• Field encryption uses AES-256-GCM with a per-tenant data key wrapped by a master key from Kubernetes Secrets (envelope encryption). A blind index (HMAC-SHA256) supports exact-match lookup on PAN and phone. Key rotation is designed at SDE-2 and drilled at Staff.
• Aadhaar is never stored. If a tenant captures it, CredX keeps only a reference ID and the last 4 digits.
• Logs redact PAN, phone, account numbers, tokens and passwords through pino redaction paths, verified by a test that greps captured logs.
• Uploads: extension and magic-byte check (PDF or CSV), 20 MB limit, PDFs with JavaScript or embedded files rejected, files stored outside any web root, and served back only through an authorized endpoint with Content-Disposition: attachment. Malware scanning is a known gap: ClamAV is not in the approved stack, so it is listed as a Staff-level decision.
• TLS terminates at the ingress. Internal traffic is plain inside the cluster network at SDE-3; mTLS is evaluated at Staff.
Threat model (STRIDE, top risks)
Threat
Example against CredX
Primary controls
Level
Spoofing
Credential stuffing on login
Rate limits, lockout, breached-password check, MFA
SDE-1 / SDE-2
Spoofing
Forged LMS repayment events
HMAC-signed webhook, timestamp window, idempotency on event id
SDE-2
Tampering
Underwriter edits a decision after the fact
Immutable decisions, hash-chained audit, maker-checker
SDE-2
Tampering
Doctored statement PDF
Balance reconciliation, PDF metadata checks, anomaly flags, human review (detection is limited and stated)
SDE-2 / SDE-3
Repudiation
"I didn't approve that loan"
Audit event with user, session, IP and request id for every action
SDE-1
Information disclosure
IDOR across tenants
Four isolation layers, 404 for foreign ids
SDE-1
Information disclosure
PII in logs or error messages
Redaction, generic 500s, log tests
SDE-1
Denial of service
Huge or malicious PDF stalls workers
Size and page limits, job timeouts, per-tenant concurrency limits in BullMQ
SDE-2
Elevation of privilege
Analyst calls the decide endpoint
Route permissions, authority limits in service, negative tests for every role
SDE-1 / SDE-2
ML-specific
Applicant games features, or a model drifts silently
Monotone constraints, human review, drift alerts, reason codes visible to reviewers
SDE-3
Privacy and consent
Consent is checked in the service layer before document processing, assessment and rescoring (FR-CON-02). A consent record states its purpose, data categories and validity. Revocation stops new processing and schedules purge of raw documents, while the decision record is kept for audit as the retention policy allows. The DPDP Act alignment document at Staff level maps each control to its obligation and lists the gaps; it makes no compliance claim.
11. Repository structure
CredX lives in one monorepo managed with npm workspaces: two JavaScript apps, one shared JavaScript package and one Python project. Each backend module keeps the same internal layout, so a prompt can say "follow the borrowers module" and mean something exact.
credx/
├─ apps/
│  ├─ web/                         # React + Vite (.js/.jsx only)
│  │  ├─ src/
│  │  │  ├─ app/                   # router, providers, QueryClient, error boundary
│  │  │  ├─ layouts/               # AuthLayout, AppLayout
│  │  │  ├─ components/ui/         # Button, Input, Table, Modal, Badge, MoneyText...
│  │  │  ├─ features/              # one folder per domain
│  │  │  │  ├─ auth/  borrowers/  applications/  documents/  underwriting/ ...
│  │  │  │  │  ├─ api.js             # TanStack Query hooks over the shared api client
│  │  │  │  │  ├─ pages/  components/  schemas.js
│  │  │  ├─ lib/                   # apiClient.js, money.js, dates.js, permissions.js
│  │  │  └─ main.jsx
│  │  └─ tests/
│  └─ api/                         # Express modular monolith (.js only)
│     ├─ src/
│     │  ├─ app.js  server.js  worker.js     # HTTP entry and BullMQ worker entry, same codebase
│     │  ├─ config/                # env parsing with Zod; fails fast on missing config
│     │  ├─ platform/              # db (knex, mongo), redis, logger, queues, context, errors, http
│     │  ├─ middleware/            # requestId, authenticate, tenantContext, authorize, validate, idempotency
│     │  └─ modules/
│     │     └─ loan-applications/
│     │        ├─ index.js                          # public facade: exports the service only
│     │        ├─ loan-applications.routes.js
│     │        ├─ loan-applications.controller.js
│     │        ├─ loan-applications.service.js
│     │        ├─ loan-applications.repository.js
│     │        ├─ loan-application.model.js
│     │        ├─ application.state-machine.js
│     │        ├─ loan-applications.jobs.js         # BullMQ processors (SDE-2+)
│     │        └─ __tests__/  (unit, integration)
│     ├─ migrations/  seeds/
│     └─ tests/                    # cross-module integration, isolation suite, API journeys
├─ packages/
│  └─ contracts/                   # Zod schemas, error codes, permission catalogue, money helpers
├─ intelligence/                   # Python 3.12 (SDE-2+)
│  ├─ pyproject.toml  uv.lock  (or requirements*.txt + pip-tools)
│  ├─ credx_ml/
│  │  ├─ api/  extraction/  nlp/  features/  models/  explain/  synth/  monitoring/
│  └─ tests/
├─ contracts/                      # JSON Schemas for Node to Python and Kafka events
├─ infra/
│  ├─ docker/                      # Dockerfiles
│  ├─ compose/                     # docker-compose.yml, compose.test.yml
│  └─ k8s/                         # base/ and overlays/{dev,staging,prod} via kustomize (built into kubectl)
├─ load-tests/                     # SDE-3
├─ docs/
│  ├─ ENGINEERING_STATUS.md        # living status document (section 14)
│  ├─ adr/  runbooks/  model-cards/  api/  architecture/
├─ .github/workflows/              # ci.yml, security.yml, deploy.yml
└─ package.json                    # root scripts: dev, test, lint, build, db:migrate, compose:up
Frontend sharing note: Zod schemas in packages/contracts are imported by both the web app (React Hook Form resolver) and the API (validate middleware). One schema therefore defines both the form validation and the server validation.
Dependency register
Each row is approved before first use. Anything not listed needs an ADR. The "proposed" rows are outside the mandated stack and wait for your approval.
Package
Purpose
Status
Introduced
express, helmet, cors, pino, pino-http
HTTP server, headers, logging
Mandated stack and support libraries
SDE-1
pg, knex
Postgres driver, query builder and migrations (no ORM)
Approved support
SDE-1
mongodb (official driver)
Mongo and GridFS
Approved support
SDE-1
ioredis, bullmq, rate-limit-redis, express-rate-limit
Redis, jobs, rate limiting
Mandated plus support
SDE-1 / SDE-2
zod
Validation on both sides
Mandated
SDE-1
argon2, jsonwebtoken
Password hashing, tokens
Approved support
SDE-1
decimal.js
Exact decimal maths for money
Approved support
SDE-1
uuid (v7)
Time-ordered ids
Approved support
SDE-1
multer
Multipart uploads streamed to GridFS
Approved support
SDE-1
jest, supertest, eslint, prettier
Tests and code quality
Mandated plus support
SDE-1
@tanstack/react-query, react-router, react-hook-form, @hookform/resolvers, tailwindcss
Frontend
Mandated
SDE-1
@testing-library/react, jest-axe
Component and accessibility tests
Approved support
SDE-1
kafkajs
Kafka client for Node.js; the Python side uses confluent-kafka (proposed, OD-04)
Mandated
SDE-3
numpy, pandas, scikit-learn, xgboost, torch, shap, spacy, nltk, transformers, pytest
ML and NLP
Mandated
SDE-2 / SDE-3
FastAPI + uvicorn
HTTP inference and extraction API for the Python service
Proposed (ADR-006)
SDE-2
pdfplumber
Text and table extraction from text-layer PDFs
Proposed (ADR-007)
SDE-2
recharts
Dashboard charts
Proposed
SDE-2
Playwright
Browser end-to-end tests (Jest and Supertest cover API journeys)
Proposed
SDE-2
k6
Load testing with JS scripts
Proposed
SDE-3
OpenTelemetry SDK, prom-client; Prometheus, Grafana, Tempo or Jaeger
Metrics and tracing
Proposed (ADR at SDE-3)
SDE-3
gitleaks, pip-audit
Secret and dependency scanning in CI
Proposed
SDE-1 / SDE-2
12. Engineering progression roadmap
CredX moves through five levels, each ending in a gate. Each level raises the difficulty of the engineering problem, not just the number of features: SDE-1 proves correctness, SDE-2 proves a complete product, SDE-3 proves reliability under failure and load, Staff proves the system holds together, and Principal proves it is ready for production with evidence.
The highlighted level is the next one to build. Prompt counts beyond SDE-1 are estimates and will be refined when each level's prompts are written.
What each level adds
Level
Prompt groups (master prompt section 11)
New engineering responsibility
Headline deliverables
SDE-1
B1–B12
Correct, tested, tenant-safe CRUD on a clean architecture
Monorepo, Compose, auth with refresh rotation, RBAC, tenancy layers 1, 2 and 4, borrowers, products, applications (state machine v1), document upload, EMI and DTI calculators, basic dashboard, CI
SDE-2
C1–C12
End-to-end workflows across async processing; transactional correctness
Consent, Python extraction and categorization, transactions, financial profiles, policies, scorecard assessment, underwriting with maker-checker, RLS, idempotency keys, hash-chained audit, BullMQ with DLQ, notifications, MFA, reports, Playwright end-to-end tests
SDE-3
D1–D12
Delivery semantics, ML lifecycle, measured performance
Outbox and Kafka with idempotent consumers, schema versioning and DLQ, synthetic data generator, feature pipeline, PD model plus calibration and SHAP, segmentation, anomaly detection, repayment prediction, model registry, drift monitoring, OpenTelemetry and Prometheus, k6 benchmarks, failure recovery tests
Staff
E1–E11
Platform-wide trade-offs and governance
Architecture review, data consistency audit, tenant scaling plan, RS256 key rotation, mTLS decision, backup and restore drill, capacity model, Kafka partitioning, connection pooling, model approval workflow, data lineage, ADR set, runbooks v1
Principal
F1–F14
Long-term direction proven with evidence
Evolution strategy, transaction-integrity review, HA design, failure injection, threat-model review, privacy architecture, model risk and fairness validation, SLOs with error budgets, cost-performance analysis, production-readiness assessment, final evaluation
What "Principal-level" does and does not mean here
The final evaluation scores the project's demonstrated scope against each level's criteria. Kafka, Kubernetes or ML do not raise the level by being present. Only evidence such as gate reports, benchmarks, drills and validation reports does. A Principal-scope project does not imply its developer held a Principal role, and the evaluation will say so.
13. Dependencies between phases
Each level depends on the previous level's gate, never just on its code. Within a level, prompts run in the order below, and a prompt may start only when every prompt it depends on has acceptance evidence recorded in docs/ENGINEERING_STATUS.md.
SDE-1 prompt order (Phase B)
Prompt
Scope (Phase B group)
Depends on
CX-1.01
Monorepo, npm workspaces, ESLint/Prettier, root scripts, docs skeleton (B1)
—
CX-1.02
Docker Compose: Postgres 16, Mongo 7, Redis 7, health checks, .env.example (B1)
1.01
CX-1.03
API platform: config, logger, error model, envelope, request id, health, money helpers in packages/contracts (B3)
1.02
CX-1.04
Web foundation: Vite, Tailwind, router, layouts, API client, UI kit, error boundary (B2)
1.01
CX-1.05
Database foundation: knex, migration runner, core tables for organizations, users, memberships, roles, audit (B4)
1.03
CX-1.06
Organization registration, login, refresh rotation, logout, lockout (B5)
1.05
CX-1.07
Tenant context, authorize, roles and permissions, users and invitations (B5, B6)
1.06
CX-1.08
Web auth flow, protected routes, organization and user screens (B5, B6)
1.04, 1.07
CX-1.09
Borrower management end to end, with PAN encryption and blind index (B7)
1.07, 1.08
CX-1.10
Loan products and loan applications end to end, state machine v1, history, If-Match (B8)
1.09
CX-1.11
Document upload to GridFS and document metadata in Postgres (B8)
1.09
CX-1.12
EMI, amortization and DTI calculators with golden tests; basic dashboard (B9)
1.10
CX-1.13
Tenant-isolation suite, API journey test, GitHub Actions CI, docs (B10)
1.10, 1.11, 1.12
CX-1.A
SDE-1 audit (B11)
1.13
CX-1.R01…
Remediation prompts generated from audit findings (B12)
CX-1.A
flowchart LR
    P101[CX-1.01 repo] --> P102[1.02 compose] --> P103[1.03 API platform] --> P105[1.05 DB] --> P106[1.06 auth] --> P107[1.07 tenancy + RBAC]
    P101 --> P104[1.04 web foundation]
    P104 --> P108[1.08 web auth]
    P107 --> P108
    P107 --> P109[1.09 borrowers]
    P108 --> P109
    P109 --> P110[1.10 applications]
    P109 --> P111[1.11 documents]
    P110 --> P112[1.12 calculations + dashboard]
    P110 --> P113[1.13 isolation + CI]
    P111 --> P113
    P112 --> P113
    P113 --> A1{{CX-1.A audit}}
    A1 -- findings --> R1[CX-1.R remediation] --> A1
    A1 -- pass --> G1((SDE-1 gate))
Cross-level dependencies
Later capability
Needs from earlier levels
SDE-2 consent and document processing
SDE-1 documents (GridFS, hash, status), borrowers, audit
SDE-2 financial profile
SDE-2 transactions, plus SDE-1 money and rounding helpers (no second money implementation)
SDE-2 assessment and underwriting
SDE-1 application state machine (extended, not rewritten), SDE-2 policies and profiles
SDE-2 RLS
SDE-1 composite foreign keys and AsyncLocalStorage tenant context
SDE-3 Kafka and outbox
SDE-2 BullMQ reliability patterns and idempotency keys; stable domain events identified at SDE-2
SDE-3 ML scoring
SDE-2 assessment pipeline with a model slot; SDE-2 Python service; synthetic data generator
SDE-3 load tests
SDE-2 seed scripts able to create 100k applications
Staff disaster recovery and capacity planning
SDE-3 metrics and benchmarks (measured, not estimated)
Principal fairness, model risk and resilience work
Staff model governance, SDE-3 monitoring, runbooks
14. Engineering gates
A level passes only when an audit run in a fresh Claude Code session finds no open S0 or S1 defects and every gate check has evidence attached: command output, test reports, screenshots or benchmark files. Written code is not evidence. A test that was not run counts as failed.
Gate procedure (every level)
1.  Run the level's audit prompt (CX-n.A) in a new session. It inspects the repository and does not trust earlier reports.
2.  The audit maps each acceptance criterion and FR/NFR ID for the level to evidence, marked Verified, Partially verified, Not verified or Missing.
3.  Findings are classified by severity (below), each with reproduction steps.
4.  A remediation prompt (CX-n.Rxx) is generated for every S0 and S1 finding, and for S2 findings you choose to fix.
5.  Remediation runs, followed by a re-audit of the affected areas plus the full regression suite.
6.  The gate is recorded in docs/ENGINEERING_STATUS.md with date, commit SHA, evidence links and accepted risks.
7.  Only then are the next level's prompts generated.
Severity classes
Severity
Definition
Gate effect
S0 Critical
Cross-tenant leak, auth bypass, money calculation error, data loss, secret exposure
Blocks the gate; fix immediately
S1 High
Broken core journey, missing audit on a financial action, failing CI, untested security path
Blocks the gate
S2 Medium
Wrong edge-case behaviour, missing index on a hot query, weak error message, flaky test
Fix or accept with a dated owner note
S3 Low
Naming, docs gaps, minor UX
Tracked as debt
Checks required at every gate
Check
Evidence
Functional verification
API journey test output, plus a recorded UI walkthrough (screenshots)
Regression
Full Jest and Pytest run; zero failures; skipped tests listed and justified
Integration
Tests against real Postgres, Mongo and Redis in Docker Compose (not mocks)
Security
Isolation suite, role negative tests, npm audit and gitleaks output
Database integrity
Migrations run up from empty and from the previous release; constraint tests
API contracts
Schema tests on every endpoint's response envelope and error codes
Architecture review
No boundary-lint violations; the audit lists deviations from this blueprint
Performance (SDE-3 and above)
Benchmark report with hardware, data volume, workload, results and limitations
Documentation
README run-from-clean verified, ADRs updated, status document current
CI
Green GitHub Actions run on the gate commit (link)
Defect assessment
Open findings list with severity and decision
Level-specific gate criteria
Level
Must be demonstrated
SDE-1
The journey from organization registration to login, borrower creation, application creation, then retrieval, update and withdraw, through both the UI and the API. Isolation suite green. Data persists across a container restart. EMI golden tests green. CI green.
SDE-2
Consent, statement upload, extraction, reconciliation, profile, assessment, underwriting queue, maker-checker approval and rejection, then dossier, all on real data paths. Jobs survive a worker kill. Audit hash chain verifies. RLS blocks a deliberately unscoped query.
SDE-3
Outbox to Kafka delivery with consumer idempotency proven by replay. DLQ handling. PD model trained and evaluated reproducibly (two runs, same metrics). SHAP reasons stored. Drift job runs. NFR-PERF targets measured with a k6 report. Traces visible across API, worker and Python.
Staff
Independent architecture review document. Restore drill meeting RPO and RTO with timings. Capacity model checked against SDE-3 measurements. Model approval workflow enforced. Each critical finding has a remediation prompt and is closed.
Principal
Threat model reviewed against the built system. Failure-injection results (database, Redis, Kafka and Python outages) with observed behaviour. Fairness and validation report. SLOs with error budgets and alerting. Runbooks exercised. Final production-readiness assessment that separates verified, partially verified, designed-only and aspirational capabilities.
Living status document template (docs/ENGINEERING_STATUS.md)
# CredX Engineering Status
Current level: SDE-1 (in progress)   Last gate: none   Gate commit: n/a

## Prompt log
| Prompt | Date | Commit | Result | Evidence | Notes |

## Requirement coverage
| ID | Status (Designed / Implemented / Verified) | Test or evidence |

## Open findings
| ID | Severity | Summary | Owner | Decision |

## Accepted risks and known limitations
Architecture decision records (initial set)
Nine decisions shape everything else. Each is copied into docs/adr/ by CX-1.01 and revisited at the Staff review.
ADR-001 Modular monolith plus one Python service
• Context: one team, an unproven product, and strong consistency needs across applications, assessments and audit.
• Decision: one Express codebase run as two processes (API and worker), with strict module boundaries. Python is separate because it is a different runtime, not because of scale.
• Alternatives: microservices per domain; a Node-only stack that shells out to Python.
• Advantages: single-transaction consistency, simple deployment, cheap refactoring of boundaries.
• Disadvantages: one deployable scales as a unit; boundary discipline depends on lint rules.
• Risks: modules erode into a big ball of mud.
• Consequences: boundary lint in CI from SDE-1; extraction candidates are evaluated with measurements at Staff level.
ADR-002 Shared-schema multi-tenancy with layered enforcement
• Context: many small and mid-size tenants; isolation failure is the worst-case incident.
• Decision: a shared database with organization_id everywhere, composite foreign keys, repository scoping, RLS from SDE-2, and an automated isolation suite.
• Alternatives: schema per tenant; database per tenant.
• Advantages: one migration path, efficient for many tenants, simple pooling.
• Disadvantages: noisy neighbours; per-tenant restore is harder.
• Risks: RLS misconfiguration, or a connection pool leaking app.org_id between requests.
• Consequences: SET LOCAL only inside transactions; a dedicated tier for large tenants is evaluated at Staff level.
ADR-003 Money as integer minor units with decimal.js
• Context: JavaScript numbers are binary floats, and an EMI mismatch of one paisa breaks reconciliation.
• Decision: BIGINT minor units in the database, strings in JSON, decimal.js for intermediate maths, and one rounding policy module.
• Alternatives: NUMERIC with JS strings everywhere; JS BigInt only.
• Advantages: exact, fast, easy to reason about.
• Disadvantages: conversion boilerplate at the edges.
• Risks: a developer uses Number() on money.
• Consequences: a lint rule and tests guard money paths; 100% coverage on money.js.
ADR-004 Postgres as system of record; Mongo for payloads
• Context: the mandated stack includes both stores, and duplication causes drift.
• Decision: every decision-relevant fact lives in Postgres. Mongo holds file bytes (GridFS), extraction output and detailed analysis payloads, referenced by id and hash.
• Alternatives: documents fully in Mongo; everything in Postgres JSONB.
• Advantages: transactional workflow state, flexible large payloads, clear ownership.
• Disadvantages: no cross-store transaction.
• Risks: orphaned Mongo payloads, or a PG row pointing to a missing payload.
• Consequences: write the payload first, then the PG row; a hash check on read; a nightly orphan sweeper.
ADR-005 GridFS for document storage
• Context: statements need storage, and no object store is in the mandated stack.
• Decision: GridFS behind a FileStorage interface.
• Alternatives: local volumes (unsafe across pods); S3 or MinIO (a new infrastructure component).
• Advantages: no new infrastructure; replicated with Mongo; backups covered.
• Disadvantages: inflates Mongo storage and backups.
• Risks: Mongo becomes a storage bottleneck at scale.
• Consequences: the interface allows swapping to object storage; volume is reviewed at Staff level.
ADR-006 Python intelligence service over HTTP (proposed: FastAPI)
• Context: extraction, NLP and ML are Python-only, and the Node API needs synchronous scoring.
• Decision: a small FastAPI service, internal-only, called by Node workers (SDE-2) and the assessment flow (SDE-3). Batch rescoring moves to Kafka at SDE-3.
• Alternatives: child-process calls from Node; Kafka-only request and reply; Flask.
• Advantages: clear contract, independent scaling of CPU-heavy work, JSON Schema contracts.
• Disadvantages: adds a dependency outside the mandated list, and a network hop.
• Risks: a Python outage blocks assessment.
• Consequences: timeouts and circuit breaking; an assessment can complete as "policy only, model unavailable" and is flagged for review.
ADR-007 Text-layer PDF and CSV only (proposed: pdfplumber)
• Context: computer vision and OCR are excluded, yet bank statements arrive as PDFs.
• Decision: extract the text layer with pdfplumber, reject image-only PDFs with NO_TEXT_LAYER, and accept CSV exports.
• Alternatives: pdf.js or pdf-parse in Node (weaker table extraction).
• Advantages: stays within the restrictions; deterministic.
• Disadvantages: scanned statements are unsupported.
• Risks: low coverage for borrowers who only have scans.
• Consequences: the UI explains the rejection; the rejection rate is tracked as a product metric.
ADR-008 BullMQ first, Kafka at SDE-3 via transactional outbox
• Context: Kafka is mandated where justified; at SDE-1 and SDE-2 nothing needs a log-based stream.
• Decision: BullMQ for jobs. Kafka is introduced at SDE-3 for loan lifecycle, repayment and risk events, published through an outbox table with idempotent consumers.
• Alternatives: Kafka from day one; dual-write to the database and Kafka.
• Advantages: complexity arrives with need; the outbox avoids lost or phantom events.
• Disadvantages: two async mechanisms coexist.
• Risks: teams misuse Kafka for job queues.
• Consequences: a written rule: jobs (do this once) go to BullMQ; facts (this happened) go to Kafka.
ADR-009 Humans decide; models recommend
• Context: automated credit decisions carry fairness, regulatory and model risk.
• Decision: every final decision is a recorded human action with reasons; straight-through processing is off by default and gated by policy and RISK_MANAGER approval.
• Alternatives: auto-approve below a PD threshold.
• Advantages: accountability, safer model rollout.
• Disadvantages: lower throughput.
• Risks: automation bias, where reviewers rubber-stamp recommendations.
• Consequences: override and agreement rates are monitored, and sampled decisions are reviewed at Principal level.