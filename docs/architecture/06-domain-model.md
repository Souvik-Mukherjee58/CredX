# 06 Domain model (A6)

This document defines CredX's modules, aggregates, value objects, state machines and domain events precisely enough to implement them without guessing.

- **Source:** derived from blueprint sections 2 and 6 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:**
  - [05 System architecture](05-system-architecture.md): module boundary rules.
  - [07 Database architecture](07-database-architecture.md): tables.
  - [08 API architecture](08-api-architecture.md): endpoints.
  - [02 Feature specification](../product/02-feature-specification.md): capabilities.
  - [04 Requirements](../product/04-requirements.md): IDs.

## Module catalogue

**How to read this catalogue:**
- **Public functions** are exported from the module's `index.js` service facade.
- **Repository access:** no other function, repository or model is reachable from another module.
- **Tenant:** every function reads the tenant from the AsyncLocalStorage request context. Functions marked `(tx)` accept an optional knex transaction from an orchestrating module.
- **Errors:** functions throw domain errors (NotFound, Conflict, BusinessRuleViolation, Forbidden, Validation), which the error handler maps to HTTP codes.
- **Names:** the function names are the contract that SDE-1 prompts follow.

| Module | Responsibility | Owns | Public functions (one-line contract) | Consumers | Level |
|---|---|---|---|---|---|
| identity | Credentials, login, tokens, sessions, lockout, MFA | users, refresh_tokens (credentials are columns of users) | `createUserWithPassword(input, tx)`: creates a user with an argon2id hash. `authenticate({ email, password, organizationSlug })`: returns `{ accessToken, refreshToken, user }` or throws Unauthenticated. `refresh(refreshToken)`: rotates the token, revokes the family on reuse. `logout(refreshToken)`. `logoutAll(userId)`. `revokeMembershipSessions(organizationId, userId, reason, tx)`: revokes only that membership's refresh tokens (used by deactivation). `revokeAllUserSessions(userId, reason, tx)`: used only by logout-all and password reset, where the user acts on their own sessions (CX-A.R07). `verifyAccessToken(token)`: returns claims. `getUser(userId)`. | organizations, middleware | SDE-1 (MFA SDE-2) |
| organizations | Tenant lifecycle, settings, memberships, roles, permissions, invitations | organizations, memberships, roles, role_permissions, invitations | `registerOrganization(input)`: one transaction creating organization, user (through identity) and ORG_OWNER membership. `getCurrentOrganization()`. `updateSettings(patch, expectedVersion)`. `lockFinancialSettings(tx)`: called on first application; currency and time zone become immutable. `inviteUser({ email, roleId })`. `acceptInvitation({ token, fullName, password })`. `listMembers(query)`. `changeMemberRole(userId, roleId, expectedVersion)`. `reactivateMember(userId, expectedVersion)` (If-Match; PA-F-29): restores a deactivated membership with its role and no session. `deactivateMember(userId, expectedVersion)` (If-Match): revokes this organization's sessions of the member only, through `identity.revokeMembershipSessions` (CX-A.R07). `getMembershipContext(orgId, userId)`: returns `{ membership, roleVersion, permissions, orgStatus }` for tenantContext. | middleware, loan-applications, all modules (settings) | SDE-1 (custom roles SDE-2) |
| borrowers | Borrower identity, contact, KYC identifiers (encrypted), employment | borrowers, borrower_identifiers (SDE-2) | `createBorrower(input)`: encrypts PAN and computes its blind index; throws Duplicate. `getBorrower(id, { unmask })`. `updateBorrower(id, patch, expectedVersion)`. `softDeleteBorrower(id)`: runs registered deletion guards. `searchBorrowers({ name, pan, phone, cursor, limit })`. `assertBorrowerActive(id, tx)`. `registerDeletionGuard(fn)`. | loan-applications, documents, consents | SDE-1 |
| consents | Purpose-bound consent: capture, validity, revocation | consents, consent_events | `recordConsent(input)`. `revokeConsent(id, reason)`. `assertValidConsent(borrowerId, purpose, tx)`: throws BusinessRuleViolation. `getConsent(id)`. `expireDueConsents(businessDate)` (scheduled). | documents, credit-assessment, portfolio | SDE-2 |
| documents | Upload, file storage interface, registry, processing status | documents (PG); GridFS files; document_extractions (Mongo) | `uploadDocument(stream, { borrowerId, applicationId, typeHint, filename })`: stores the file then the row; throws Duplicate or Validation. `getDocument(id)`. `openContentStream(id)`. `listByBorrower(borrowerId, query)`. SDE-2: `enqueueProcessing(id, tx)`, `claimForProcessing(id, attempt)`, `completeProcessing(id, result)`, `failProcessing(id, reason)`, `reprocess(id)`. | transactions, financial-analysis, underwriting (evidence) | SDE-1 metadata, SDE-2 processing |
| transactions | Statement accounts, periods, normalized transactions | bank_accounts, statement_periods, transactions | `ingestStatement(documentId, parsed, tx)`: inserts the period and transactions and reconciles. `listByDocument(documentId, query)`. `listByBorrower(borrowerId, range)`. `recategorize(id, category, reason)`. | financial-analysis, underwriting | SDE-2 |
| financial-analysis | EMI, DTI, profiles, analysis payloads | financial_profiles (PG); financial_analyses (Mongo) | `calculateEmiSchedule({ principal, annualRate, tenureMonths })`: pure. `calculateDti({ income, obligations, proposedEmi })`: pure. SDE-2: `buildProfile(borrowerId)`: creates a new immutable version. `getProfile(id)`. `getLatestProfile(borrowerId)`. | underwriting, credit-assessment, reporting | SDE-1 calculators, SDE-2 profiles |
| products | Loan products and their bounds | loan_products | `createProduct(input)`. `updateProduct(id, patch, expectedVersion)`. `listProducts(query)`. `getProduct(id)`. `assertApplicationFits(productId, { amount, tenureMonths, borrowerType })`: throws BusinessRuleViolation. | loan-applications, credit-assessment | SDE-1 |
| policies | Versioned lending policies | policies, policy_versions | `createDraft(productId, rules)`. `updateDraft(versionId, rules, expectedVersion)`. `publish(versionId)`: makes it ACTIVE and retires the previous one. `discardDraft(versionId)`. `getActiveVersion(productId)`. `getVersion(id)`. SDE-3: `simulate(versionId, n)`. | credit-assessment, underwriting | SDE-2 |
| credit-assessment | Runs policy, scorecard and model; eligibility and recommendation | credit_assessments, assessment_reasons | `runAssessment(applicationId)` (job): returns an immutable assessment. `getAssessment(id)`. `getLatestForApplication(applicationId)`. SDE-3: `replay(assessmentId)`, `batchReassess(segmentId)`. | loan-applications, underwriting, audit (dossier) | SDE-2 (model SDE-3) |
| loan-applications | Application lifecycle and the state machine; orchestrates submit, assess and case creation | loan_applications, application_state_history | `createApplication(input)`. `updateDraft(id, patch, expectedVersion)`. `getApplication(id)`: includes `allowedActions`. `listApplications(query)`. `submit(id, expectedVersion, reason)`. `withdraw(id, expectedVersion, reason)`. `getHistory(id)`. `transition(id, action, context, tx)`: the single internal entry point to the state machine. `countByStatus()`: read-only, for reporting. | underwriting, portfolio, reporting, web (allowed actions) | SDE-1 |
| underwriting | Case queue, assignment, decisions, maker-checker, conditions, overrides, sanction offers | underwriting_cases, underwriting_decisions, decision_conditions, sanction_offers | `createCase(applicationId, tx)`. `listQueue(query)`. `claim(caseId)`. `assign(caseId, userId)`. `decide(caseId, decision, expectedVersion)`. `approveAsChecker(caseId, expectedVersion)`. `returnToMaker(caseId, reason)`. `markConditionsMet(caseId)`. `getEvidence(caseId)`. | loan-applications (through transition), audit (dossier) | SDE-2 |
| portfolio | Booked loans, schedules, repayments, DPD, signals, segments | loans, repayment_schedules, repayment_events, risk_signals | `ingestLmsEvent(event)`: idempotent on external_event_id. `ingestLmsCsv(stream)`. SDE-3: `computeDpd(businessDate)`, `raiseSignals(businessDate)`, `acknowledgeSignal(id)`, `listLoans(query)`, `listSignals(query)`, `listSegments()`. | reporting, credit-assessment (batch) | SDE-2 ingestion, SDE-3 monitoring |
| models | Model registry, inference records, metrics (Node side) | model_versions, inference_records, model_metrics | `registerVersion(input)`. `transitionVersion(id, action)`. `recordInference(record, tx)`. `recordMetrics(versionId, metrics)`. `getServingVersion(name)`. | credit-assessment, portfolio | SDE-3 (approval Staff) |
| notifications | In-app (and later email) notifications and preferences | notifications | `notify({ recipients, type, payload }, tx)`: enqueues delivery. `listForUser(query)`. `markRead(id)`. | underwriting, documents, portfolio, models | SDE-2 |
| audit | Append-only, hash-chained audit trail; verification; dossier assembly | audit_events, audit_chain_heads | `record(event, tx)`: appends with the next seq (and hash from SDE-2). `list(query)`. SDE-2: `verifyChain()`, `buildDossier(applicationId)`. | every module | SDE-1 (hash chain SDE-2) |
| reporting | Read models, dashboard, CSV exports (no owned business writes) | report_jobs (metadata only) | `getDashboardSummary()`. SDE-2: `requestReport(input)`, `getReport(id)`. | web | SDE-1 basic, SDE-2 full |
| intelligence (Python service) | Extraction, transaction NLP, features, scoring, SHAP | model artifacts and training datasets (files) | HTTP: `POST /v1/extract`, `POST /v1/classify-transactions`, `POST /v1/features`, `POST /v1/score` (SDE-3), `GET /v1/models`, `GET /healthz`. Stateless; never writes to CredX databases. | worker (documents, credit-assessment, portfolio) | SDE-2 (ML SDE-3) |

**Reporting module level (CX-A.R04, closes part of PA-F-13):** the `reporting` module starts at SDE-1, because FR-RPT-01 requires the basic dashboard (`GET /dashboard/summary`) at SDE-1. This refines the blueprint module table, which introduces reporting at SDE-2. At SDE-1 it has no owned table and reads through `loan-applications.countByStatus()` and the borrowers query service.

**Two notes on ownership:**
- **Credentials:** the blueprint lists "credentials" for identity. CredX keeps password_hash and lockout fields on `users`, and MFA secrets in a separate table at SDE-2 (see 07), rather than a standalone credentials table.
- **Invitations:** owned by `organizations`, because accepting one creates a membership; the user record is created through `identity`.

## Aggregates and invariants

| Aggregate | Root and children | Invariants (each enforced in the owning service, and in the database where noted) | Requirements |
|---|---|---|---|
| Organization | organization, memberships, roles, invitations | At least one active ORG_OWNER at all times. Currency and time zone cannot change once `financial_settings_locked_at` is set (first application), nor the currency once a loan product or a borrower exists. Slug unique (database). | FR-ORG-02, FR-ORG-05, NFR-FIN-05 |
| User | user, refresh tokens | Email unique, case-insensitive (database). Tokens stored only as hashes. A rotated token's reuse revokes its family. | FR-IAM-02, FR-IAM-03, NFR-SEC-03 |
| Borrower | borrower, identifiers, consents (by reference) | PAN unique per tenant among non-deleted borrowers (database partial unique on the blind index). Soft delete only. No delete while an application is non-terminal or a loan is active. | FR-BOR-01, FR-BOR-02 |
| Document | document, extraction (Mongo) | Content hash unique per borrower (database). Status moves forward only, except FAILED to QUEUED on reprocess and PROCESSING being re-claimed by a later retry attempt. | FR-DOC-01, FR-DOC-02 |
| FinancialProfile | profile snapshot, input document ids, analysis payload | Immutable after creation. Records analysis version, code version and reconciliation status. The payload hash must match on read. | FR-FIN-03, FR-FIN-04, NFR-AUD-03 |
| PolicyVersion | policy, version, rule set | Immutable once ACTIVE or RETIRED. Exactly one ACTIVE version per policy per product (database partial unique). | FR-POL-01, FR-POL-02 |
| LoanApplication | application, state history | Amount and tenure within product bounds. Editable only in DRAFT. Transitions only along the state machine. Every transition writes one history row and one audit event in the same transaction. | FR-APP-01 to FR-APP-04 |
| CreditAssessment | assessment, reasons | References exactly one profile snapshot, one policy version and at most one model version. Immutable. | FR-ASM-01, FR-ASM-02, NFR-AUD-01 |
| UnderwritingCase | case, decisions, conditions, sanction offer | One open case per application (database partial unique). Checker differs from maker (database CHECK). Every decision has at least one reason code. | FR-UW-01 to FR-UW-07 |
| Loan | loan, schedule, repayment events | Created only from an APPROVED application with a booking event. Repayment events append-only and idempotent on external_event_id (database unique). | FR-PF-01, NFR-AUD-02 |
| ModelVersion | version, metrics | Hashes, commit, feature list and metrics required at registration. Serves only when APPROVED (from Staff level). | FR-ML-01, FR-ML-04 |

## Value objects

| Value object | Shape | Rules | Requirements |
|---|---|---|---|
| Money | `{ amountMinor: BigInt, currency: 'INR' }` inside services; `{ "amountMinor": "50000000", "currency": "INR" }` in JSON; `amount_minor BIGINT` plus `currency CHAR(3)` in Postgres | Arithmetic only through `money.js` helpers backed by decimal.js. Cross-currency arithmetic throws. Never converted to a JavaScript Number. Negative values only where a column allows it (none at SDE-1). | NFR-FIN-01, NFR-FIN-05 |
| Rate | Annual rate as a decimal string with 6 places, for example `'0.145000'`; `NUMERIC(9,6)` in Postgres | Range 0 to 9.999999. Monthly rate = annual rate / 12, computed in decimal.js and never rounded before use. | FR-FIN-01 |
| BusinessDate | ISO date `YYYY-MM-DD` in the organization's business time zone; `DATE` in Postgres | Created only through `dates.js` from an instant plus the organization time zone. Never from server-local time. | NFR-FIN-06 |
| ReasonCode | `{ code: 'HIGH_DTI', source, text, weight }`, with source one of POLICY, SCORECARD, MODEL, UNDERWRITER | `code` is UPPER_SNAKE and stable. `text` comes from the versioned reason dictionary. `weight` is a decimal string (points or SHAP contribution). | FR-ASM-01, NFR-ML-02 |
| PolicyRuleSet | `{ schemaVersion, knockouts[], scorecard{ attributes[{ name, bands[{ min, max, points, reasonCode }], missingBand }] }, recommendationBands[], limits{ maxDti, maxAmountToIncomeMultiple }, referralTriggers[], makerCheckerThreshold: Money, straightThroughEnabled: false }` | Validated against a JSON Schema on save (FR-POL-01). Bands may not overlap or leave gaps. `straightThroughEnabled` must be false unless FR-UW-08 conditions hold (Staff). Immutable once the version is ACTIVE. This is an outline; the exact schema is fixed at SDE-2. | FR-POL-01, FR-POL-02, FR-UW-08 |

## State machines

**Notation used in every transition table:**
- **Permission:** the route permission.
- **Guard conditions:** each guard is followed by the error code returned when it fails.
- **"system":** the transition is performed by a worker job, not a user.
- **Level:** the level at which the transition first exists.
- **Implementation:** state-machine tables live in one file per aggregate (for example `loan-applications/application.state-machine.js`). The service, the API (`allowedActions`) and the web app all read from that file.

### LoanApplication

This machine is copied exactly from the blueprint.

```mermaid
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
    PENDING_APPROVAL --> CONDITIONALLY_APPROVED: checker approves with conditions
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
```

The diagram shows the full application lifecycle from DRAFT to the four terminal states. Only DRAFT, SUBMITTED and WITHDRAWN exist at SDE-1.

**Rules for every transition in the table below:**
- **Concurrency:** every user-triggered transition needs If-Match. Missing returns 412 PRECONDITION_FAILED; a stale version returns 409 VERSION_MISMATCH.
- **Illegal transitions:** any transition not listed returns 409 INVALID_STATE_TRANSITION.
- **What each transition writes:** one application_state_history row and one `application.state_changed` audit event, in the same transaction.

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | create | DRAFT | applications:write | Borrower exists and not deleted (404 NOT_FOUND); product exists and ACTIVE (422 BUSINESS_RULE_VIOLATION); amount and tenure within product bounds (422 BUSINESS_RULE_VIOLATION); valid body (400 VALIDATION_FAILED) | application.created | History row with from_status NULL; `organizations.lockFinancialSettings(tx)` on the tenant's first application | SDE-1 |
| DRAFT | submit | SUBMITTED | applications:submit | Still within product bounds and product ACTIVE (422 BUSINESS_RULE_VIOLATION); from SDE-2 valid consent for credit assessment (422 BUSINESS_RULE_VIOLATION) | application.state_changed | Sets submitted_at; from SDE-2 enqueues the assessment job | SDE-1 |
| DRAFT | withdraw | WITHDRAWN | applications:submit | Reason supplied (400 VALIDATION_FAILED) | application.state_changed | None | SDE-1 |
| SUBMITTED | withdraw | WITHDRAWN | applications:submit | Reason supplied (400 VALIDATION_FAILED) | application.state_changed | From SDE-2 removes any queued assessment job | SDE-1 |
| SUBMITTED | assessment job started | IN_ASSESSMENT | system | Guarded update WHERE status = 'SUBMITTED' (job stops silently if not matched); consent still valid (job ends, application stays SUBMITTED, analyst notified) | application.state_changed | None | SDE-2 |
| IN_ASSESSMENT | assessment complete | ASSESSED | system | Assessment row stored in the same transaction | application.state_changed | Enqueues case creation | SDE-2 |
| IN_ASSESSMENT | assessment failed (retryable) | SUBMITTED | system | Failure classified retryable | application.state_changed | Job retried with backoff; after max attempts, dead-letter queue and notification | SDE-2 |
| ASSESSED | case created | IN_UNDERWRITING | system | No other open case (409 CONFLICT, handled as idempotent no-op) | application.state_changed | underwriting case created in the same transaction | SDE-2 |
| ASSESSED | withdraw | WITHDRAWN | applications:submit | Reason supplied (400 VALIDATION_FAILED) | application.state_changed | None | SDE-2 |
| IN_UNDERWRITING | maker approves above threshold | PENDING_APPROVAL | underwriting:decide | Actor holds the claimed case (403 FORBIDDEN); reason codes present (400 VALIDATION_FAILED); justification if overriding the recommendation (400 VALIDATION_FAILED); amount above the policy maker-checker threshold | application.state_changed | Case moves to PENDING_CHECK; checkers notified | SDE-2 |
| IN_UNDERWRITING | approve within authority | APPROVED | underwriting:decide | As above, plus amount at or below the threshold and the actor's authority limit (422 BUSINESS_RULE_VIOLATION) | application.state_changed | Sanction offer generated; case DECIDED | SDE-2 |
| IN_UNDERWRITING | approve with conditions | CONDITIONALLY_APPROVED | underwriting:decide | At least one condition with a due date (400 VALIDATION_FAILED); authority limit (422 BUSINESS_RULE_VIOLATION) | application.state_changed | Conditions stored; case DECIDED | SDE-2 |
| IN_UNDERWRITING | reject with reasons | REJECTED | underwriting:decide | At least one reason code (400 VALIDATION_FAILED) | application.state_changed | Case DECIDED | SDE-2 |
| IN_UNDERWRITING | withdraw | WITHDRAWN | applications:submit | Reason supplied (400 VALIDATION_FAILED) | application.state_changed | Case CANCELLED | SDE-2 |
| PENDING_APPROVAL | checker approves | APPROVED | underwriting:approve-as-checker | Actor is not the maker (422 BUSINESS_RULE_VIOLATION); actor holds SENIOR_UNDERWRITER (403 FORBIDDEN); within the checker's authority limit (422 BUSINESS_RULE_VIOLATION) | application.state_changed | Sanction offer generated; case DECIDED | SDE-2 |
| PENDING_APPROVAL | checker approves with conditions (built, finish run task 4) | CONDITIONALLY_APPROVED | underwriting:approve-as-checker | As checker approves; at least one condition | application.state_changed | Case DECIDED with outcome CONDITIONALLY_APPROVED | SDE-2 |
| PENDING_APPROVAL | checker returns | IN_UNDERWRITING | underwriting:return | Actor is not the maker (422 BUSINESS_RULE_VIOLATION); reason supplied (400 VALIDATION_FAILED) | application.state_changed | Case back to ASSIGNED (maker) | SDE-2 |
| CONDITIONALLY_APPROVED | conditions met (built, finish run task 4: POST /underwriting/cases/{id}/conditions-met) | APPROVED | underwriting:decide | Reason supplied (400 VALIDATION_FAILED); not yet confirmed (409 INVALID_STATE_TRANSITION); above the maker approval limit, not by anyone who took part in the approval (422 BUSINESS_RULE_VIOLATION; database trigger too). Conditions are confirmed together, not one by one | application.state_changed, underwriting_case.conditions_met | Outbox loan_application.conditions_met; the case records conditions_met_by and conditions_met_at; decided_at keeps the decision time. Sanction offer not built | SDE-2 |
| CONDITIONALLY_APPROVED | conditions not met in time (not built) | EXPIRED | system (scheduled) | A condition due date has passed in the organization's business time zone | application.state_changed | Notification to the case owner | SDE-2 |
| APPROVED | LMS booking event (not built) | BOOKED | integration key (HMAC) | Valid signature and timestamp window (401 UNAUTHENTICATED); idempotent on external_event_id | application.state_changed | Loan and schedule created | SDE-2 |
| APPROVED | offer validity lapsed (not built) | EXPIRED | system (scheduled) | Offer validity date passed in the business time zone | application.state_changed | Notification | SDE-2 |

### Document

```mermaid
stateDiagram-v2
    [*] --> UPLOADED: upload (SDE-1)
    UPLOADED --> QUEUED: enqueue with valid consent (SDE-2)
    QUEUED --> PROCESSING: worker claims
    PROCESSING --> PROCESSING: later retry attempt re-claims
    PROCESSING --> PROCESSED: extraction and ingest succeed
    PROCESSING --> REJECTED: NO_TEXT_LAYER or other permanent reason
    PROCESSING --> FAILED: retries exhausted
    QUEUED --> REJECTED: consent revoked before processing
    FAILED --> QUEUED: reprocess
    PROCESSED --> [*]
    REJECTED --> [*]
```

The diagram shows document processing status. SDE-1 creates documents in UPLOADED and stops there. At SDE-2 the upload transaction moves straight from UPLOADED to QUEUED.

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | upload | UPLOADED | documents:write | Borrower exists (404 NOT_FOUND); PDF or CSV by magic bytes, at most 20 MB, no JavaScript or embedded files (400 VALIDATION_FAILED); hash not already stored for this borrower (409 DUPLICATE) | document.uploaded | GridFS file written first | SDE-1 |
| UPLOADED | enqueue | QUEUED | documents:write | Valid consent for statement analysis (422 BUSINESS_RULE_VIOLATION) | document.status_changed | BullMQ job `document.process` with jobId `doc_{documentId}_v{version}` ([Data processing architecture](data-processing-architecture.md)) | SDE-2 |
| QUEUED | worker claims | PROCESSING | system | Guarded update: `status = 'QUEUED'`, or `status = 'PROCESSING' AND processing_attempt < this attempt`; otherwise the job ends as a no-op | document.status_changed | processing_attempt set | SDE-2 |
| PROCESSING | later retry attempt re-claims | PROCESSING | system | Same guarded update with a higher attempt number | none (attempt recorded on the row) | — | SDE-2 |
| PROCESSING | extraction and ingest succeed | PROCESSED | system | Extraction payload stored in Mongo first; statement period and transactions inserted in the same Postgres transaction | document.status_changed | extraction_ref set; `profile.build` job enqueued | SDE-2 |
| PROCESSING | permanent failure | REJECTED | system | failure_reason is one of NO_TEXT_LAYER, ENCRYPTED_PDF, PAGE_LIMIT_EXCEEDED, UNSUPPORTED_LAYOUT, CONSENT_REVOKED | document.rejected | Uploader notified | SDE-2 |
| PROCESSING | retries exhausted | FAILED | system | Attempts reached max (3) | document.status_changed | Job in dead-letter queue, alert, uploader notified | SDE-2 |
| QUEUED | consent revoked | REJECTED | system | Consent no longer valid when the job starts | document.rejected | failure_reason CONSENT_REVOKED | SDE-2 |
| FAILED | reprocess | QUEUED | documents:write | Valid consent (422 BUSINESS_RULE_VIOLATION); a REJECTED or PROCESSED document cannot be reprocessed (409 INVALID_STATE_TRANSITION) | document.status_changed | New job: the transition increments the document version, so the job id `doc_{documentId}_v{version}` is new | SDE-2 |

### UnderwritingCase

```mermaid
stateDiagram-v2
    [*] --> OPEN: assessment complete
    OPEN --> ASSIGNED: claim or assign
    ASSIGNED --> ASSIGNED: reassign
    ASSIGNED --> OPEN: refer (unassign with referral)
    ASSIGNED --> PENDING_CHECK: maker approves above threshold
    PENDING_CHECK --> ASSIGNED: checker returns
    PENDING_CHECK --> DECIDED: checker approves
    ASSIGNED --> DECIDED: approve, approve with conditions, or reject
    OPEN --> CANCELLED: application withdrawn
    ASSIGNED --> CANCELLED: application withdrawn
    DECIDED --> [*]
    CANCELLED --> [*]
```

The diagram shows the underwriting case lifecycle that runs alongside the application's IN_UNDERWRITING and PENDING_APPROVAL states.

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | assessment complete | OPEN | system | No other open case for the application (database partial unique; duplicate is a no-op) | underwriting_case.created | Queued by product and priority | SDE-2 |
| OPEN | claim | ASSIGNED | underwriting:claim | Still OPEN (409 CONFLICT) | underwriting_case.claimed | assignee set | SDE-2 |
| OPEN | assign | ASSIGNED | underwriting:assign | Assignee holds underwriting:decide (422 BUSINESS_RULE_VIOLATION) | underwriting_case.assigned | Assignee notified | SDE-2 |
| ASSIGNED | reassign | ASSIGNED | underwriting:assign | Same as assign; If-Match (409 VERSION_MISMATCH) | underwriting_case.assigned | Both users notified | SDE-2 |
| ASSIGNED | refer | OPEN | underwriting:decide | Actor is the assignee (403 FORBIDDEN); reason code (400 VALIDATION_FAILED) | underwriting_case.referred | Referral flag and raised priority | SDE-2 |
| ASSIGNED | maker approves above threshold | PENDING_CHECK | underwriting:decide | See LoanApplication IN_UNDERWRITING to PENDING_APPROVAL | underwriting_decision.recorded | Application to PENDING_APPROVAL | SDE-2 |
| PENDING_CHECK | checker returns | ASSIGNED | underwriting:return | Actor is not the maker (422 BUSINESS_RULE_VIOLATION) | underwriting_decision.returned | Application to IN_UNDERWRITING | SDE-2 |
| PENDING_CHECK | checker approves | DECIDED | underwriting:approve-as-checker | Actor is not the maker (422 BUSINESS_RULE_VIOLATION); SENIOR_UNDERWRITER (403 FORBIDDEN) | underwriting_decision.checker_approved | Application to APPROVED; sanction offer | SDE-2 |
| ASSIGNED | approve, approve with conditions, reject | DECIDED | underwriting:decide | See LoanApplication transitions | underwriting_decision.recorded | Application status follows | SDE-2 |
| OPEN or ASSIGNED | application withdrawn | CANCELLED | system | Application moved to WITHDRAWN in the same transaction | underwriting_case.cancelled | Assignee notified | SDE-2 |

### Consent

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: record
    ACTIVE --> REVOKED: revoke
    ACTIVE --> EXPIRED: valid_to passed
    REVOKED --> [*]
    EXPIRED --> [*]
```

The diagram shows that consent can only end, by revocation or expiry. A consent is "valid" when it is ACTIVE and the current instant lies between valid_from and valid_to.

The consent's captured terms (purpose, data categories, validity and capture method) never change (FR-CON-01). Status changes are appended to consent_events. `consents.status` is a projection updated only in the same transaction, and a trigger blocks updates to every other column.

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | record | ACTIVE | consents:manage | Borrower exists (404 NOT_FOUND); purpose, data categories, valid_from, valid_to and capture method present; valid_to after valid_from (400 VALIDATION_FAILED) | consent.recorded | consent_events row | SDE-2 |
| ACTIVE | revoke | REVOKED | consents:manage | Not already ended (409 INVALID_STATE_TRANSITION) | consent.revoked, consent.purge_scheduled | Processing blocked; purge scheduled per retention policy (FR-CON-03) | SDE-2 |
| ACTIVE | valid_to passed | EXPIRED | system (scheduled) | valid_to earlier than now | consent.expired | Processing blocked for that purpose | SDE-2 |

### PolicyVersion

```mermaid
stateDiagram-v2
    [*] --> DRAFT: create draft
    DRAFT --> DRAFT: edit
    DRAFT --> ACTIVE: publish
    DRAFT --> DISCARDED: discard
    ACTIVE --> RETIRED: newer version published, or retire
    RETIRED --> [*]
    DISCARDED --> [*]
```

The diagram shows policy versions. "Published" means ACTIVE or RETIRED, and both are immutable (FR-POL-02).

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | create draft | DRAFT | policies:manage | Product exists (404 NOT_FOUND); rules valid against the schema (400 VALIDATION_FAILED) | policy_version.created | None | SDE-2 |
| DRAFT | edit | DRAFT | policies:manage | If-Match (409 VERSION_MISMATCH); rules valid (400 VALIDATION_FAILED) | policy_version.updated | None | SDE-2 |
| DRAFT | publish | ACTIVE | policies:publish | Rules valid (400 VALIDATION_FAILED); straightThroughEnabled false unless FR-UW-08 is met (422 BUSINESS_RULE_VIOLATION) | policy_version.published | Previous ACTIVE version becomes RETIRED in the same transaction; Redis policy cache entry added | SDE-2 |
| DRAFT | discard | DISCARDED | policies:manage | Still DRAFT (409 INVALID_STATE_TRANSITION) | policy_version.discarded | None | SDE-2 |
| ACTIVE | retire | RETIRED | policies:publish | Product submissions are then blocked until a new version is published (warning returned) | policy_version.retired | None | SDE-2 |
| ACTIVE or RETIRED | edit | — | — | Always rejected (409 INVALID_STATE_TRANSITION) | — | — | SDE-2 |

### ModelVersion

```mermaid
stateDiagram-v2
    [*] --> CANDIDATE: register
    CANDIDATE --> VALIDATED: independent evaluation passes
    CANDIDATE --> REJECTED: evaluation fails
    VALIDATED --> APPROVED: risk manager approves
    VALIDATED --> REJECTED: risk manager rejects
    APPROVED --> RETIRED: replaced or withdrawn
    REJECTED --> [*]
    RETIRED --> [*]
```

The diagram shows the model lifecycle from blueprint section 9. Before Staff level, the move to APPROVED is a documented manual step (FR-ML-04).

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | register | CANDIDATE | system (training pipeline) | artifact_sha256, training_data_sha256, git_commit, feature list, metrics and model card present (400 VALIDATION_FAILED); no excluded attribute in features (400 VALIDATION_FAILED) | model_version.registered | None | SDE-3 |
| CANDIDATE | evaluation passes | VALIDATED | system | Evaluation on the out-of-time test window recorded | model_version.validated | None | SDE-3 |
| CANDIDATE | evaluation fails | REJECTED | system | Below the baseline margin recorded in the model card | model_version.rejected | None | SDE-3 |
| VALIDATED | approve | APPROVED | models:approve | Fairness report attached at Principal level (422 BUSINESS_RULE_VIOLATION); actor holds RISK_MANAGER (403 FORBIDDEN) | model_version.approved | Serving service may load it | SDE-3 manual, Staff enforced |
| VALIDATED | reject | REJECTED | models:approve | Reason supplied (400 VALIDATION_FAILED) | model_version.rejected | None | SDE-3 |
| APPROVED | retire | RETIRED | models:approve | A replacement is APPROVED, or the reason is supplied (400 VALIDATION_FAILED) | model_version.retired | Serving switches; earlier inference records keep their version | SDE-3 |

### Loan

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: LMS booking event
    ACTIVE --> DELINQUENT: LMS reports delinquent
    DELINQUENT --> ACTIVE: LMS reports cured
    ACTIVE --> CLOSED: LMS reports closed
    DELINQUENT --> CLOSED: LMS reports closed
    DELINQUENT --> WRITTEN_OFF: LMS reports written off
    CLOSED --> [*]
    WRITTEN_OFF --> [*]
```

The diagram shows loan status as reported by the lender's LMS. CredX's own DPD and delinquency buckets (FR-PF-02) are computed separately and do not change this status.

| From | Action | To | Permission | Guard conditions (error on failure) | Audit event | Side effects | Level |
|---|---|---|---|---|---|---|---|
| (new) | booking event | ACTIVE | integration key (HMAC) | Signature and timestamp window (401 UNAUTHENTICATED); application APPROVED (409 INVALID_STATE_TRANSITION); idempotent on external_event_id | loan.booked | Application to BOOKED; schedule stored | SDE-2 |
| ACTIVE | delinquent reported | DELINQUENT | integration key | As above | lms_event.received | Signal evaluation at SDE-3 | SDE-2 |
| DELINQUENT | cured reported | ACTIVE | integration key | As above | lms_event.received | None | SDE-2 |
| ACTIVE or DELINQUENT | closed reported | CLOSED | integration key | As above | lms_event.received | Monitoring stops | SDE-2 |
| DELINQUENT | written off reported | WRITTEN_OFF | integration key | As above. An event that is not a valid transition (for example ACTIVE straight to WRITTEN_OFF) is stored, answered with 409 INVALID_STATE_TRANSITION and raises a reconciliation alert; the loan status is not changed. | lms_event.received | Outcome recorded for model labels | SDE-2 |

## Domain events catalogue

Domain events are facts in past tense, named `aggregate.verb_past`. They are produced inside the owning module's transaction:
- **SDE-2:** as BullMQ jobs where a side effect is needed.
- **SDE-3:** as outbox rows published to Kafka.

CX-A.04 turns these into Kafka topics and payload schemas. Audit event names in [02 Feature specification](../product/02-feature-specification.md) are a separate, finer-grained catalogue.

| Domain event | Producer module | First produced at |
|---|---|---|
| organization.registered | organizations | SDE-1 (audit only; published SDE-3) |
| organization.suspended | organizations | SDE-2 |
| borrower.created | borrowers | SDE-1 (published SDE-3) |
| borrower.deleted | borrowers | SDE-1 (published SDE-3) |
| consent.recorded | consents | SDE-2 |
| consent.revoked | consents | SDE-2 |
| consent.expired | consents | SDE-2 |
| document.uploaded | documents | SDE-1 (published SDE-3) |
| document.processed | documents | SDE-2 |
| document.rejected | documents | SDE-2 |
| document.failed | documents | SDE-2 |
| financial_profile.created | financial-analysis | SDE-2 |
| policy_version.published | policies | SDE-2 |
| loan_application.created | loan-applications | SDE-1 (published SDE-3) |
| loan_application.submitted | loan-applications | SDE-1 (published SDE-3) |
| loan_application.withdrawn | loan-applications | SDE-1 (published SDE-3) |
| credit_assessment.completed | credit-assessment | SDE-2 |
| credit_assessment.failed | credit-assessment | SDE-2 |
| underwriting_case.created | underwriting | SDE-2 |
| underwriting_case.assigned | underwriting | SDE-2 |
| underwriting_decision.recorded | underwriting | SDE-2 |
| loan_application.approved | loan-applications | SDE-2 |
| loan_application.conditionally_approved | loan-applications | SDE-2 |
| loan_application.rejected | loan-applications | SDE-2 |
| loan_application.expired | loan-applications | SDE-2 |
| sanction_offer.generated | underwriting | SDE-2 |
| loan.booked | portfolio | SDE-2 |
| repayment.received | portfolio | SDE-2 |
| loan.status_changed | portfolio | SDE-2 |
| loan.dpd_changed | portfolio | SDE-3 |
| risk_signal.raised | portfolio | SDE-3 |
| model_version.registered | models | SDE-3 |
| model_version.approved | models | SDE-3 (enforced Staff) |
| model_drift.detected | models | SDE-3 |

## Decision authority

Models and rules recommend; people decide (ADR-009, FR-UW-07).

1. **Recommendations** come from rules and models:
   - **Knock-out rules** block submission or force a referral. They never set REJECTED.
   - **The scorecard and the PD model** produce APPROVE, REFER or DECLINE with reason codes.
   - **The assessment** never moves the application past ASSESSED.
2. **Decisions** are human:
   - APPROVED, CONDITIONALLY_APPROVED and REJECTED are reachable only through the underwriting decision and checker actions in the tables above. Each has an authenticated `decided_by`, reason codes and, for overrides, a justification.
   - Code review and the FR-UW-07 test check that no other code path writes those statuses.
3. **Straight-through approval:**
   - It is a policy-version flag (`straightThroughEnabled`), off by default.
   - It can be enabled only on a published policy version, with RISK_MANAGER approval at Staff level (FR-UW-08).
   - Until then the flag is rejected at publish time.

## Related ADRs

- [ADR-0001](../adr/0001-modular-monolith-plus-python-service.md): Modular monolith plus one Python service
- [ADR-0004](../adr/0004-postgres-system-of-record-mongo-payloads.md): PostgreSQL system of record, MongoDB payloads
- [ADR-0009](../adr/0009-humans-decide-models-recommend.md): Humans decide, models recommend
