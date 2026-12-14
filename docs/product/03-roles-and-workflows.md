# 03 Roles and workflows (A3)

This document describes who uses CredX, what each role may do, and how the nine core journeys run, including their failure paths.

- **Source:** derived from sections 1, 6, 8 and 10 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Capabilities:** specified in [02 Feature specification](02-feature-specification.md).
- **Requirement IDs:** in [04 Requirements](04-requirements.md).
- **Purpose:** the [01 PRD](01-prd.md) explains why CredX exists.
- **Example data:** fake values only (PAN ABCDE1234F, phone +91 90000 00000, email names@example.com).

## Personas

| Persona | Role in CredX | Goal | Pain today |
|---|---|---|---|
| Priya, Org Admin | ORG_ADMIN | Set up the organization, users, products and policies | Policy changes need engineering help |
| Arjun, Credit Analyst | CREDIT_ANALYST | Onboard borrowers, collect consented documents, prepare the assessment | Reading 12 months of statements by hand |
| Meera, Underwriter | UNDERWRITER | Decide applications in a queue with clear evidence | Evidence is scattered across email and spreadsheets |
| Vikram, Senior Underwriter | SENIOR_UNDERWRITER | Approve above-threshold cases (checker), handle overrides | No record of why a junior approved |
| Neha, Risk Manager | RISK_MANAGER | Tune policy, watch portfolio risk and model health | Learns about defaults after the fact |
| Sanjay, Auditor | AUDITOR | Reconstruct any decision months later | Cannot prove which rule version applied |
| Platform Operator | PLATFORM_ADMIN (CredX staff) | Onboard tenants, operate the platform | Must never need to read tenant borrower data |

ORG_OWNER has no separate persona. The user who registers the organization (Priya in J1) is its first ORG_OWNER.

## System roles and permission matrix

**What the matrix covers:**
- **Rows:** every permission string in the blueprint's endpoint catalogue (section 8) and security section (section 10).
- **Cells:** Y means the system role holds the permission; blank means it does not.
- **Key permissions:** come from blueprint section 10.
- **Read permissions:** each role also gets the read permissions its journeys need, marked in the Notes column where this goes beyond section 10.

**Rules that apply on top of the matrix:**
1. **Authority limits:** holding a permission never bypasses an authority limit or maker-checker. The maker and checker of a case are always different users (FR-UW-04).
2. **ORG_OWNER:** has every tenant permission, per the blueprint's "everything in the tenant". Billing and ownership transfer have no permission string in the blueprint yet.
3. **PLATFORM_ADMIN:** holds **no tenant-data permission**. Its tenant-lifecycle permissions belong to a separate platform catalogue, defined at Staff level with time-boxed, audited break-glass (FR-ORG-04).
4. **pii:read:** given by default only to ORG_OWNER. Other users get it only through a custom role (FR-IAM-08). Without it, PAN, phone and account numbers are masked (NFR-SEC-04).
5. **LMS integration:** the LMS endpoint uses a per-tenant HMAC integration key, not a user permission (FR-PF-01).
6. **Naming questions:** under OD-10, still open:
   - `applications:create` appears only in the blueprint's middleware example, while the catalogue uses `applications:write`.
   - `underwriting:*` in the catalogue is expanded below into its five actions.
   - `underwriting:read` and `policies:read` are proposed read permissions for listing cases and policies.

| Permission | ORG_OWNER | ORG_ADMIN | CREDIT_ANALYST | UNDERWRITER | SENIOR_UNDERWRITER | RISK_MANAGER | AUDITOR | PLATFORM_ADMIN | Notes |
|---|---|---|---|---|---|---|---|---|---|
| org:read | Y | Y | Y | Y | Y | Y | Y | | Read own organization settings |
| org:update | Y | Y | | | | | | | |
| users:read | Y | Y | | | | | Y | | |
| users:invite | Y | Y | | | | | | | |
| users:manage | Y | Y | | | | | | | Role changes, deactivation |
| borrowers:read | Y | | Y | Y | Y | Y | Y | | Masked PII unless pii:read |
| borrowers:write | Y | | Y | | | | | | |
| consents:manage | Y | | Y | | | | | | |
| documents:read | Y | | Y | Y | Y | | Y | | Evidence view for underwriters |
| documents:write | Y | | Y | | | | | | |
| transactions:recategorize | Y | | Y | | | | | | |
| profiles:read | Y | | Y | Y | Y | Y | Y | | |
| profiles:create | Y | | Y | | | | | | |
| products:read | Y | Y | Y | Y | Y | Y | Y | | |
| products:manage | Y | Y | | | | | | | |
| applications:read | Y | | Y | Y | Y | Y | Y | | |
| applications:create | Y | | Y | | | | | | OD-10: alias of applications:write or separate |
| applications:write | Y | | Y | | | | | | |
| applications:submit | Y | | Y | | | | | | Submit and withdraw actions |
| calculations:use | Y | | Y | Y | Y | Y | | | |
| dashboard:read | Y | Y | Y | Y | Y | Y | Y | | |
| policies:read | Y | Y | | Y | Y | Y | Y | | Proposed (OD-10) |
| policies:manage | Y | Y | | | | | | | |
| policies:publish | Y | | | | | Y | | | |
| assessments:run | Y | | Y | | | Y | | | Re-run and batch reassessment |
| assessments:read | Y | | Y | Y | Y | Y | Y | | |
| underwriting:read | Y | | | Y | Y | Y | Y | | Proposed (OD-10): queue and case view |
| underwriting:claim | Y | | | Y | Y | | | | |
| underwriting:assign | Y | | | | Y | | | | Assign and reassign |
| underwriting:decide | Y | | | Y | Y | | | | Within authority limit |
| underwriting:approve-as-checker | Y | | | | Y | | | | Never the maker |
| underwriting:return | Y | | | | Y | | | | Checker returns a case |
| audit:read | Y | | | | | | Y | | Audit events, verification, dossiers |
| reports:create | Y | | | | | Y | | | |
| reports:read | Y | | | | | Y | Y | | |
| portfolio:read | Y | | | | | Y | Y | | |
| models:read | Y | | | | | Y | Y | | |
| models:approve | Y | | | | | Y | | | Staff level |
| pii:read | Y | | | | | | | | Grant by custom role only |

## Journeys

Each journey lists its trigger, actors, preconditions, permission checks, the PII it touches, a diagram, its steps, failure and edge paths, the data it writes and the audit events it emits. The SDE level is given where a journey spans levels.

### J1 Tenant registration and setup

- **Trigger:** a lender decides to start using CredX.
- **Actors:** Priya (becomes ORG_OWNER), invited users, Neha (RISK_MANAGER, publishes the first policy).
- **Preconditions:** the email is not registered; the organization slug is free.
- **Permission checks:**
  - **Registration:** public and rate-limited.
  - **Setup:** users:invite; products:manage; policies:manage and policies:publish (SDE-2).
- **PII touched:** staff names and emails only; no borrower PII.
- **Levels:** SDE-1 for steps 1–6; SDE-2 for policy steps 7–8.

```mermaid
sequenceDiagram
    actor P as Priya
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    actor N as Neha
    P->>W: Fill registration form
    W->>A: POST /auth/register-organization
    A->>DB: One transaction - organization, user, ORG_OWNER membership, audit event
    A-->>W: 201 with access token and refresh cookie
    P->>A: POST /auth/invitations (Neha, RISK_MANAGER)
    A->>DB: Invitation and audit event
    N->>A: POST /auth/invitations/accept (token in body)
    A->>DB: Membership and audit event
    P->>A: POST /loan-products
    A->>DB: Product and audit event
    P->>A: Create policy draft (SDE-2)
    N->>A: POST /policies/:id/versions/:v/actions/publish
    A->>DB: Version becomes ACTIVE, audit event
```

The diagram shows registration in one transaction, an invitation and its acceptance, product creation, and the first policy published by a risk manager.

**Steps and system responses:**
1. Priya submits the registration form. The API validates the password (at least 12 characters, not breached) and creates the organization, user and ORG_OWNER membership in one transaction, returning 201 with tokens.
2. Priya sets legal name, registration identifiers, currency (INR) and time zone (Asia/Kolkata). The API saves them with PATCH /organizations/current.
3. Priya invites Neha as RISK_MANAGER and Arjun as CREDIT_ANALYST. The API stores single-use invites valid for 72 hours.
4. Neha accepts. The API creates her membership.
5. Priya creates a loan product with amount, tenure and rate bounds. The API validates min ≤ max.
6. The dashboard shows the empty pipeline.
7. (SDE-2) Priya drafts a policy version; the API validates the rules JSON against the schema.
8. (SDE-2) Neha publishes it. The version becomes immutable and ACTIVE.

**Failure and edge paths:**
- **Email already registered:** 409 DUPLICATE; nothing is created.
- **Weak or breached password:** 400 VALIDATION_FAILED.
- **More than 10 registration requests per minute from one IP:** 429 RATE_LIMITED.
- **Invite reused or older than 72 hours:** 404 NOT_FOUND.
- **Invitee already has a CredX account:** they must enter that account's current password. Their password is never changed through an invitation. A wrong password returns the same 401 as login and counts toward lockout. If they are already a member of this organization, 409 CONFLICT (added CX-A.R01).
- **An ORG_ADMIN (not Priya, who is ORG_OWNER) invites someone as RISK_MANAGER, ORG_ADMIN, ORG_OWNER or SENIOR_UNDERWRITER:** 403 FORBIDDEN; only an ORG_OWNER may grant those roles. Nobody may change their own role (422 BUSINESS_RULE_VIOLATION) (added CX-A.R01).
- **An ORG_ADMIN tries to demote or deactivate an ORG_OWNER, another ORG_ADMIN or a RISK_MANAGER:** 403 FORBIDDEN, nothing changes. Only an ORG_OWNER may change or deactivate those members, and nobody may deactivate themselves (422) (added CX-A.R05).
- **Product with min amount above max:** 400 VALIDATION_FAILED.
- **An ORG_ADMIN publishes a policy:** 403 FORBIDDEN (policies:publish belongs to RISK_MANAGER and ORG_OWNER).
- **Priya tries to demote herself while she is the only ORG_OWNER:** 422 BUSINESS_RULE_VIOLATION (FR-ORG-05).

**Data written:** organizations, users, memberships, refresh_tokens, loan_products, policies, policy_versions, audit_events.

**Audit events:** organization.registered, organization.updated, user.invited, invitation.accepted, product.created, policy_version.created, policy_version.published.

### J2 Borrower onboarding with consent

- **Trigger:** a borrower applies to the lender.
- **Actors:** Arjun (CREDIT_ANALYST).
- **Preconditions:** Arjun is an active member; no borrower with the same PAN exists in the tenant.
- **Permission checks:** borrowers:write; consents:manage (SDE-2); documents:write.
- **PII touched:** full name, date of birth, phone, PAN (fake example ABCDE1234F), employment and income declaration.
- **Levels:** SDE-1 creates borrowers; consent and the wizard arrive at SDE-2.

```mermaid
sequenceDiagram
    actor AR as Arjun
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    AR->>W: Wizard step 1 - identity
    W->>A: POST /borrowers
    A->>A: Encrypt PAN, compute blind index
    A->>DB: Borrower row and audit event
    A-->>W: 201 borrower (PAN masked)
    AR->>W: Wizard step 2 - employment and income
    W->>A: PATCH /borrowers/:id
    AR->>W: Wizard step 3 - consent
    W->>A: POST /borrowers/:id/consents
    A->>DB: Consent, consent event, audit event
    A-->>W: 201 consent
    AR->>W: Wizard step 4 - documents (see J3)
```

The diagram shows the four wizard steps, PAN encryption before storage, and consent being recorded before documents can be added.

**Steps and system responses:**
1. Arjun enters identity details. The API checks the PAN format, encrypts the PAN, computes pan_bidx, checks for a duplicate and stores the borrower. The response shows the PAN masked.
2. Arjun records employment type and declared income. The API saves them.
3. (SDE-2) Arjun records consent with purpose "statement analysis", data categories, validity and capture method. The API stores it immutably.
4. Arjun moves to documents (J3). The wizard blocks this step until a valid consent exists.

**Failure and edge paths:**
- **Same PAN already in this tenant:** 409 DUPLICATE, with a link to the existing borrower.
- **Invalid PAN format:** 400 VALIDATION_FAILED.
- **An Aadhaar number entered in full:** rejected; only a reference id and the last 4 digits may be stored.
- **valid_to before valid_from on consent:** 400 VALIDATION_FAILED.
- **Wizard abandoned part-way:** completed steps stay saved.
- **Encryption key unavailable:** 500 INTERNAL_ERROR, and nothing is stored in plain text.

**Data written:** borrowers, borrower_identifiers, consents, consent_events, audit_events.

**Audit events:** borrower.created, borrower.updated, consent.recorded.

### J3 Statement upload and processing

- **Trigger:** Arjun uploads 6–12 months of bank statements.
- **Actors:** Arjun (CREDIT_ANALYST), the worker, the intelligence service.
- **Preconditions:** the borrower exists; a valid consent for statement analysis exists (SDE-2).
- **Permission checks:** documents:write (upload, reprocess); documents:read (status, transactions).
- **PII touched:**
  - **Bank account numbers:** encrypted as account_no_enc.
  - **Transaction descriptions:** may contain names and UPI handles; they are cleaned and redacted from logs.
- **Levels:** SDE-1 stores the upload only; processing is SDE-2.

```mermaid
flowchart TD
    U[POST /borrowers/:id/documents] --> C{Valid consent?}
    C -- no --> E1[422 BUSINESS_RULE_VIOLATION, nothing stored]
    C -- yes --> V{PDF or CSV, at most 20 MB, not duplicate?}
    V -- no --> E2[400 VALIDATION_FAILED or 409 DUPLICATE]
    V -- yes --> S[Store in GridFS, then document row QUEUED, 202]
    S --> J[Worker claims job, guarded update to PROCESSING]
    J --> T{Text layer present?}
    T -- no --> R[REJECTED, reason NO_TEXT_LAYER, notify analyst]
    T -- yes --> X[Extract, classify, parse, categorize]
    X --> F{Call succeeded?}
    F -- no --> RT{Retries left?}
    RT -- yes --> J
    RT -- no --> D[FAILED, job to dead-letter queue, alert and notify]
    F -- yes --> REC{Opening + credits - debits = closing?}
    REC -- yes --> P[PROCESSED, reconciled true]
    REC -- no --> PU[PROCESSED, reconciled false, profile will be UNRECONCILED]
    P --> PB[Enqueue profile.build]
    PU --> PB
```

The flowchart shows the upload checks, the three failure outcomes (NO_TEXT_LAYER rejection, retry exhaustion to the dead-letter queue, reconciliation failure) and the successful path to a profile build.

**Steps and system responses:**
1. Arjun uploads a statement PDF. The API checks consent, type, size and duplicate hash, streams the file to GridFS, inserts the document as QUEUED with an audit event, enqueues document.process with job id `doc_{documentId}_v{version}`, and returns 202.
2. A worker takes the job and moves the document to PROCESSING only if it is still QUEUED.
3. The worker sends the file to the intelligence service for extraction and transaction classification.
4. The worker writes the extraction payload to Mongo, then in one Postgres transaction inserts the statement period and transactions, reconciles balances, sets PROCESSED and writes the audit event.
5. The worker enqueues profile.build for the borrower. The document view shows status and transactions.

**Failure and edge paths:**
- **Image-only PDF:** REJECTED with failure_reason NO_TEXT_LAYER. The UI explains that scanned statements are not supported and suggests a CSV export.
- **Reconciliation failure:** the document is PROCESSED with reconciled false. The resulting profile is UNRECONCILED and cannot produce an APPROVE recommendation.
- **Intelligence service error or timeout:** retried 3 times with exponential backoff, then FAILED. The job moves to the dead-letter queue, an alert is raised and Arjun is notified. Arjun can reprocess (FAILED to QUEUED).
- **Worker killed mid-job:** the job is retried; the guarded update stops a second worker processing it at the same time.
- **Duplicate enqueue:** a no-op, because the job id `doc_{documentId}_v{version}` is the same for the same document version.
- **Consent revoked while queued:** the worker re-checks consent and stops without processing (see J8).

**Data written:** documents, GridFS files and chunks, document_extractions, bank_accounts, statement_periods, transactions, notifications, audit_events.

**Audit events:** document.uploaded, document.status_changed, document.rejected.

### J4 Application to recommendation

- **Trigger:** Arjun submits a loan application.
- **Actors:** Arjun (CREDIT_ANALYST), the worker, the intelligence service (SDE-3).
- **Preconditions:** the borrower and product exist; the application is DRAFT; from SDE-2 a valid consent, a financial profile and an ACTIVE policy version exist.
- **Permission checks:** applications:write; applications:submit; profiles:create; assessments:read.
- **PII touched:** borrower identity (masked in views), declared income, the financial profile.
- **Levels:** SDE-1 stops at SUBMITTED; assessment and case creation are SDE-2; PD and SHAP are SDE-3.

```mermaid
sequenceDiagram
    actor AR as Arjun
    participant A as API
    participant DB as PostgreSQL
    participant Q as BullMQ
    participant WK as Worker
    participant PY as Intelligence service
    AR->>A: POST /loan-applications (DRAFT)
    AR->>A: POST /loan-applications/:id/actions/submit with If-Match
    A->>DB: Check bounds and consent, DRAFT to SUBMITTED, history, audit
    A->>Q: Enqueue assessment job
    A-->>AR: 200 SUBMITTED
    WK->>DB: SUBMITTED to IN_ASSESSMENT
    WK->>DB: Load profile and ACTIVE policy version
    WK->>PY: POST /v1/score (SDE-3)
    PY-->>WK: PD, risk grade, SHAP reasons
    WK->>DB: Assessment and reasons, IN_ASSESSMENT to ASSESSED, audit
    WK->>DB: Create underwriting case, ASSESSED to IN_UNDERWRITING
```

The diagram shows submission with optimistic concurrency, the asynchronous assessment with optional model scoring, and automatic creation of the underwriting case.

**Steps and system responses:**
1. Arjun creates a DRAFT application. The API checks amount and tenure against the product bounds.
2. Arjun submits with If-Match. The API checks bounds and consent, moves DRAFT to SUBMITTED, writes history and audit, and enqueues the assessment.
3. The worker moves the application to IN_ASSESSMENT and runs knock-outs, the scorecard and eligibility on the latest profile and ACTIVE policy version, plus PD and SHAP from SDE-3.
4. The worker stores the immutable assessment with reason codes and moves the application to ASSESSED.
5. The worker creates exactly one underwriting case and moves the application to IN_UNDERWRITING. The case appears in the queue for its product and priority.

**Failure and edge paths:**
- **Amount outside product bounds:** 422 BUSINESS_RULE_VIOLATION.
- **No If-Match:** 412 PRECONDITION_FAILED. **Stale version:** 409 VERSION_MISMATCH.
- **No valid consent at submit:** 422 BUSINESS_RULE_VIOLATION.
- **Knock-out hit:** submission is blocked (422) or the recommendation is forced to REFER; never a final rejection.
- **Assessment failure (retryable):** IN_ASSESSMENT returns to SUBMITTED and the job retries.
- **Model unavailable (SDE-3):** completes as "policy only, model unavailable", flagged for review.
- **Unreconciled profile:** the recommendation is REFER, never APPROVE.
- **Withdraw from SUBMITTED or ASSESSED:** allowed; any open case closes.

**Data written:** loan_applications, application_state_history, financial_profiles, financial_analyses, credit_assessments, assessment_reasons, inference_records (SDE-3), underwriting_cases, audit_events.

**Audit events:** application.created, application.state_changed, financial_profile.created, assessment.completed, assessment.failed, underwriting_case.created.

### J5 Underwriting decision with maker-checker

- **Trigger:** a case is in the underwriting queue.
- **Actors:** Meera (UNDERWRITER, maker), Vikram (SENIOR_UNDERWRITER, checker).
- **Preconditions:** the application is IN_UNDERWRITING with one open case.
- **Permission checks:** underwriting:read, underwriting:claim, underwriting:decide (Meera); underwriting:approve-as-checker, underwriting:return (Vikram); authority limits in the service.
- **PII touched:** borrower identity (masked), transactions, profile and documents in the evidence view.
- **Level:** SDE-2.

```mermaid
flowchart TD
    Q[Case in queue] --> CL[Meera claims case]
    CL --> EV[Meera reviews evidence and reason codes]
    EV --> D{Meera's decision}
    D -- reject with reasons --> RJ[REJECTED]
    D -- refer --> RF[Stays IN_UNDERWRITING, referred]
    D -- conditional approve with conditions --> CA[CONDITIONALLY_APPROVED]
    D -- approve --> OV{Differs from recommendation?}
    OV -- yes, no justification --> E1[400 VALIDATION_FAILED]
    OV -- yes, with justification --> TH
    OV -- no --> TH{Above policy threshold?}
    TH -- no --> AP[APPROVED, sanction offer]
    TH -- yes --> PA[PENDING_APPROVAL]
    PA --> CK{Checker}
    CK -- Meera tries to check --> E2[422 BUSINESS_RULE_VIOLATION]
    CK -- Vikram approves --> AP
    CK -- Vikram returns --> EV
    CA -- all conditions met --> AP
    CA -- conditions not met in time --> EX[EXPIRED]
```

The flowchart shows Meera's decision paths, the override justification check, the maker-checker split above the threshold, and how conditional approvals resolve.

**Steps and system responses:**
1. Meera opens the queue and claims a case. The API assigns it to her and returns the evidence: profile, transactions, assessment, reason codes and documents.
2. Meera decides with reason codes. A conditional approval needs at least one condition. A decision that differs from the recommendation needs a justification and is flagged as an override.
3. Within her authority and below the threshold, an approval moves the application to APPROVED and generates the indicative sanction offer with its schedule.
4. Above the threshold, the application moves to PENDING_APPROVAL and Vikram is notified.
5. Vikram approves (APPROVED with sanction offer) or returns the case to IN_UNDERWRITING with reasons.
6. For a conditional approval, the application moves to APPROVED when all conditions are met, or EXPIRED when they are not met in time.

**Failure and edge paths:**
- **Case claimed by someone else:** 409 CONFLICT.
- **Decision without a reason code, or conditional approval without a condition:** 400 VALIDATION_FAILED.
- **Amount above Meera's authority limit:** 422 BUSINESS_RULE_VIOLATION.
- **Meera tries to approve as checker:** 422 BUSINESS_RULE_VIOLATION. **A user without SENIOR_UNDERWRITER tries:** 403 FORBIDDEN.
- **Two concurrent decisions:** one succeeds; the other gets 409 VERSION_MISMATCH.
- **Application withdrawn while the case is open:** the case closes and any decision returns 409 INVALID_STATE_TRANSITION.

**Data written:** underwriting_cases, underwriting_decisions, decision_conditions, loan_applications, application_state_history, notifications, audit_events.

**Audit events:** underwriting_case.claimed, underwriting_decision.recorded, underwriting_decision.override_recorded, underwriting_decision.checker_approved, underwriting_decision.returned, sanction_offer.generated, application.state_changed.

### J6 Booking and repayment monitoring

- **Trigger:** the lender's LMS disburses an approved loan and later records repayments.
- **Actors:** the LMS (integration), the worker, Neha (RISK_MANAGER).
- **Preconditions:** the application is APPROVED; the tenant has an LMS integration key.
- **Permission checks:** an HMAC-signed request with the tenant integration key; portfolio:read and reports:create for Neha.
- **PII touched:** the loan reference and repayment amounts. Borrower identity is not sent by the LMS beyond the application reference.
- **Levels:** SDE-2 ingestion; SDE-3 DPD, early warning, segmentation and prediction.

```mermaid
sequenceDiagram
    participant L as Lender LMS
    participant A as API
    participant DB as PostgreSQL
    participant WK as Worker
    actor N as Neha
    L->>A: POST /integrations/lms/events booking (HMAC signed)
    A->>A: Verify signature and timestamp window
    A->>DB: Loan, schedule, APPROVED to BOOKED, audit
    A-->>L: 200
    L->>A: POST /integrations/lms/events repayment
    A->>DB: Insert repayment event (unique on external_event_id)
    A-->>L: 200 (same response on replay)
    WK->>DB: Daily DPD and buckets in org time zone (SDE-3)
    WK->>DB: Early-warning signals (SDE-3)
    WK-->>N: Notification for new signal
    N->>A: GET /portfolio/signals
```

The diagram shows signed LMS events creating the loan and repayments idempotently, then the daily jobs that compute DPD and raise early-warning alerts.

**Steps and system responses:**
1. The LMS posts a booking event. The API verifies HMAC and the timestamp window, creates the loan and schedule, and moves the application to BOOKED.
2. The LMS posts repayment events, by API or CSV. Each is stored once per external_event_id; a replay returns the original response.
3. (SDE-3) A daily job computes DPD and delinquency buckets for each loan in the organization's time zone.
4. (SDE-3) Signal jobs detect DPD rise, cash-flow deterioration, anomalies and PD migration, and store risk_signals and next-instalment miss predictions.
5. Neha is notified, reviews signals and segments, and acknowledges each signal.

**Failure and edge paths:**
- **Invalid signature or stale timestamp:** 401 UNAUTHENTICATED and nothing stored.
- **Booking event for an application that is not APPROVED:** 409 INVALID_STATE_TRANSITION.
- **Repayment for an unknown loan:** 404 NOT_FOUND.
- **Duplicate event:** no second row.
- **Out-of-order repayment:** stored, and DPD recomputed on the next run.
- **DPD job run just after midnight Asia/Kolkata:** uses the organization's business date, not the UTC date.
- **Same signal condition on the same business date:** no duplicate signal.

**Data written:** loans, repayment_schedules, repayment_events, loan_applications, application_state_history, risk_signals, inference_records, notifications, audit_events.

**Audit events:** lms_event.received, loan.booked, repayment.recorded, risk_signal.raised, risk_signal.acknowledged.

### J7 Auditor reconstructs a decision

- **Trigger:** an internal or external audit query about a past decision.
- **Actors:** Sanjay (AUDITOR).
- **Preconditions:** the application has a recorded decision.
- **Permission checks:** audit:read; applications:read; pii:read only if granted.
- **PII touched:** borrower identity, masked unless pii:read is granted; every unmasked view writes pii.unmasked.
- **Level:** SDE-2 (dossier and hash chain); SDE-3 adds model version and SHAP reasons.

```mermaid
sequenceDiagram
    actor S as Sanjay
    participant A as API
    participant DB as PostgreSQL
    participant M as MongoDB
    S->>A: GET /loan-applications/:id/dossier
    A->>DB: Application, state history, assessment, policy version, model version, decisions, audit events
    A->>M: Analysis and extraction payloads
    A->>A: Check payload hashes against stored sha256
    A-->>S: Dossier
    S->>A: GET /audit-events/verify
    A->>DB: Recompute hash chain for the organization
    A-->>S: Chain intact, or first broken seq
```

The diagram shows the dossier being assembled from Postgres and Mongo with hash checks, followed by the audit-chain verification.

**Steps and system responses:**
1. Sanjay opens the application's dossier. The API returns:
   - **Inputs:** application data, the profile version and its input documents (with hashes).
   - **Versions:** the exact policy version and, from SDE-3, the model version.
   - **Reasons and decisions:** reason codes from every source, every human decision with actor and time, and the full state history.
   - **Audit:** the related audit events.
2. Sanjay exports the dossier. The export is audited.
3. Sanjay runs the integrity check. The API recomputes the organization's hash chain and reports intact, or the first broken seq.

**Failure and edge paths:**
- **Application of another tenant:** 404 NOT_FOUND.
- **A Mongo payload whose hash does not match:** the dossier marks that payload as an integrity failure and still returns the Postgres facts.
- **A broken chain:** verification reports the first broken seq and raises an alert.
- **Auditor without pii:read:** PII stays masked.

**Data written:** audit_events only (the auditor reads).

**Audit events:** dossier.exported, audit.chain_verified, pii.unmasked (when applicable).

### J8 Consent revocation and its downstream effects

- **Trigger:** the borrower withdraws consent and the analyst records the revocation.
- **Actors:** Arjun (CREDIT_ANALYST), the worker.
- **Preconditions:** a valid consent exists.
- **Permission checks:** consents:manage.
- **PII touched:** consent details; raw documents scheduled for purge.
- **Level:** SDE-2. Retention timing is enforced at Staff level (NFR-PRIV-01).

```mermaid
flowchart TD
    RV[POST /consents/:id/revoke] --> ST{Consent already revoked?}
    ST -- yes --> E1[409 INVALID_STATE_TRANSITION]
    ST -- no --> W[Record revocation in consent_events, audit]
    W --> B[Block new processing, assessment and rescoring for that purpose]
    W --> QJ[Queued jobs re-check consent and stop]
    W --> PG[Schedule purge of raw documents per retention policy]
    B --> K[Decisions, assessments and audit events kept for audit]
    PG --> K
```

The flowchart shows what revocation blocks, what it schedules for purge, and what it keeps for audit.

**Steps and system responses:**
1. Arjun revokes the consent. The API records the revocation as a new consent event (the original record is unchanged) with an audit event.
2. New uploads for processing, reprocessing, assessments and rescoring for that purpose return 422 BUSINESS_RULE_VIOLATION.
3. Queued or running jobs re-check consent before writing results, and stop.
4. Purge of raw documents and derived data is scheduled per the retention policy. Decision records, assessments and audit events are kept as the retention policy allows.

**Failure and edge paths:**
- **Revoking twice:** 409 INVALID_STATE_TRANSITION.
- **Application in underwriting when consent is revoked:** the case stays open for a human decision. The underwriter sees that consent was revoked, and no new assessment can run.
- **Booked loan monitoring:** rescoring stops if the monitoring purpose was revoked; repayment facts from the LMS are still recorded.

**Data written:** consent_events, documents (purge schedule), audit_events.

**Audit events:** consent.revoked, consent.purge_scheduled.

### J9 User lockout and token-reuse detection

- **Trigger:** repeated failed logins, or a stolen refresh token is replayed.
- **Actors:** a user (or an attacker), the API.
- **Preconditions:** the user exists.
- **Permission checks:** public auth routes, rate-limited; refresh and logout need the cookie and the X-CSRF header.
- **PII touched:** email address and IP address in audit events.
- **Level:** SDE-1.

```mermaid
sequenceDiagram
    actor U as User or attacker
    participant A as API
    participant DB as PostgreSQL
    U->>A: POST /auth/login wrong password (attempts 1 to 4)
    A->>DB: failed_login_count plus 1, audit
    A-->>U: 401 UNAUTHENTICATED
    U->>A: POST /auth/login wrong password (attempt 5 within 15 minutes)
    A->>DB: Set locked_until, audit user.locked
    A-->>U: 401 UNAUTHENTICATED
    U->>A: POST /auth/login correct password while locked
    A-->>U: 401 UNAUTHENTICATED (same message)
    U->>A: POST /auth/refresh with an already rotated token
    A->>DB: Revoke whole token family, audit refresh_token.reuse_detected
    A-->>U: 401 UNAUTHENTICATED
```

The diagram shows the five-attempt lockout, the identical response while locked, and family-wide revocation when a rotated refresh token is reused.

**Steps and system responses:**
1. Each failed login increments failed_login_count and writes an audit event. The response is the same 401 for an unknown email and for a wrong password.
2. The 5th failure within 15 minutes sets locked_until and writes user.locked.
3. While locked, any login returns the same 401.
4. A successful login after the lock ends resets the counter.
5. On refresh, a token that has already been rotated triggers revocation of every token in its family. Both the attacker and the legitimate user must log in again.

**Failure and edge paths:**
- **More than 10 auth requests per minute per IP:** 429 RATE_LIMITED with Retry-After.
- **Two tabs refreshing at once with the same token:** one succeeds and the other is treated as reuse, which revokes the family. This is accepted behaviour; the user logs in again.
- **Refresh without the X-CSRF header:** 403 FORBIDDEN.
- **Expired access token:** 401 TOKEN_EXPIRED.

**Data written:** users (failed_login_count, locked_until), refresh_tokens (revoked_at), audit_events.

**Audit events:** user.login_failed, user.locked, user.login_succeeded, refresh_token.reuse_detected.

## SDE-1 screens and routes

Added CX-A.R03, closing PA-F-08. This is the screen inventory for CX-1.04 and CX-1.08 to CX-1.12.
- **Implementation:** React Router routes in `apps/web`.
- **Gating:** screens are gated for display only. The API enforces every permission ([Authorization](../architecture/authorization.md)).

**SDE-1 gate journey steps:**
- **G1-1:** register an organization.
- **G1-2:** log in.
- **G1-3:** create a borrower.
- **G1-4:** create an application.
- **G1-5:** retrieve it.
- **G1-6:** update it.
- **G1-7:** withdraw it.

| Screen | Route | Access | API endpoints | Gate step |
|---|---|---|---|---|
| Register organization | `/register` | Public (AuthLayout) | POST /auth/register-organization | G1-1 |
| Log in, with organization choice | `/login` | Public (AuthLayout). The organization slug field is shown when the API answers 422 asking for `organizationSlug` (OD-13). | POST /auth/login, POST /auth/refresh (silent refresh on load) | G1-2 |
| Accept invitation | `/invitations/accept#token=...` | Public (AuthLayout). The token is read from the URL fragment and sent in the body. | POST /auth/invitations/accept | — |
| Dashboard | `/` | dashboard:read | GET /dashboard/summary | G1-5 |
| Organization settings | `/settings/organization` | org:read (edit needs org:update) | GET and PATCH /organizations/current | — |
| Users and invitations | `/settings/users` | users:read (invite needs users:invite; role change, deactivate and reactivate need users:manage) | GET /users, POST /auth/invitations, PATCH /users/{id}/role, POST /users/{id}/deactivate, POST /users/{id}/reactivate | — |
| Borrower list and search | `/borrowers` | borrowers:read | GET /borrowers (name prefix), POST /borrowers/search (exact PAN or phone) | G1-3 |
| Borrower create | `/borrowers/new` | borrowers:write | POST /borrowers | G1-3 |
| Borrower detail | `/borrowers/:id` | borrowers:read (unmask needs pii:read) | GET /borrowers/{id}, GET /borrowers/{id}/documents, GET /loan-applications?borrowerId= | G1-3 |
| Borrower edit | `/borrowers/:id/edit` | borrowers:write | PATCH /borrowers/{id}, DELETE /borrowers/{id} | — |
| Documents (upload, list, download) | Panel on `/borrowers/:id` | documents:write to upload, documents:read to list and download | POST /borrowers/{id}/documents, GET /documents/{id}, GET /documents/{id}/content | — |
| Loan products | `/products` | products:read (create and edit need products:manage) | GET /loan-products, POST /loan-products, PATCH /loan-products/{id} | G1-4 (a product must exist) |
| Application list | `/applications` | applications:read | GET /loan-applications | G1-5 |
| Application create | `/applications/new` | applications:write | POST /loan-applications, GET /loan-products, POST /borrowers/search | G1-4 |
| Application detail, with history and allowed actions | `/applications/:id` | applications:read (submit and withdraw need applications:submit) | GET /loan-applications/{id}, GET /loan-applications/{id}/history, POST .../actions/submit, POST .../actions/withdraw | G1-5, G1-7 |
| Application edit (DRAFT only) | `/applications/:id/edit` | applications:write | PATCH /loan-applications/{id} | G1-6 |
| EMI and DTI calculators | `/tools/calculators` | calculations:use | POST /calculations/emi, POST /calculations/dti | — |

**Layouts:** `AuthLayout` for public screens; `AppLayout` (navigation, user menu, organization name, logout) for every other screen.

**UI-kit components** (blueprint section 11, `apps/web/src/components/ui/`):
- `Button`, `Input`, `Table`, `Modal`, `Badge` and `MoneyText`. `MoneyText` formats `{ amountMinor, currency }` with Indian digit grouping and never uses a JavaScript number.
- The blueprint's "..." leaves room for form helpers (select, date input, form field with error text) and an error boundary page. Each needs keyboard access and labels (NFR-ACC-01).
