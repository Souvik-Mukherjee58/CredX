# 02 Feature specification (A2)

This document specifies each of the 30 core capabilities: what it does, its rules, the data and audit events it touches, how it fails, and how it is accepted.

- **Source:** derived from the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Requirement IDs:** defined in [04 Requirements](04-requirements.md).
- **Journeys:** in [03 Roles and workflows](03-roles-and-workflows.md).
- **Purpose:** the [01 PRD](01-prd.md) explains why each capability exists.

**Conventions:**
- **Error codes** are the blueprint's API error codes, for example VALIDATION_FAILED, NOT_FOUND, INVALID_STATE_TRANSITION, VERSION_MISMATCH, BUSINESS_RULE_VIOLATION, DUPLICATE and FORBIDDEN.
- **Audit event names** follow the pattern `entity.action`. They are proposed names; the final catalogue is fixed when FR-AUD-01 is implemented. The full list is at the end of this document.
- **Tables and collections** use the names in blueprint section 7.
- **Example data** is fake (for example PAN ABCDE1234F, phone +91 90000 00000).

## Capability coverage

| ID | Capability | Owning module | FR IDs | First level | Full level |
|---|---|---|---|---|---|
| C01 | Organization onboarding and management | organizations, identity | FR-IAM-01, FR-IAM-05, FR-ORG-02, FR-ORG-05 | SDE-1 | SDE-2 |
| C02 | Multi-tenant architecture | organizations (all tenant modules) | FR-ORG-01 | SDE-1 | SDE-2 |
| C03 | Authentication and authorization | identity | FR-IAM-02, FR-IAM-03, FR-IAM-04, FR-IAM-06, FR-IAM-09, FR-IAM-10 | SDE-1 | Staff |
| C04 | Role-based access control | organizations | FR-IAM-07, FR-IAM-08, FR-IAM-11, FR-IAM-12 | SDE-1 | SDE-2 |
| C05 | Borrower onboarding | borrowers | FR-BOR-02, FR-BOR-04 | SDE-1 | SDE-2 |
| C06 | Borrower profile management | borrowers | FR-BOR-01, FR-BOR-03, FR-BOR-05 | SDE-1 | Staff |
| C07 | Consent-based financial data collection | consents | FR-CON-01, FR-CON-02, FR-CON-03 | SDE-2 | Staff |
| C08 | Financial document ingestion | documents | FR-DOC-01, FR-DOC-02 | SDE-1 | SDE-2 |
| C09 | Bank statement text extraction and processing | documents, intelligence | FR-DOC-03, FR-DOC-04, FR-DOC-05 | SDE-2 | SDE-3 |
| C10 | Financial data normalization | transactions | FR-DOC-05, FR-TXN-01, FR-TXN-02, FR-TXN-03 | SDE-2 | SDE-2 |
| C11 | Income and expense analysis | financial-analysis | FR-TXN-02, FR-FIN-03, FR-FIN-04 | SDE-2 | SDE-2 |
| C12 | Cash flow analysis | financial-analysis | FR-FIN-03, FR-FIN-05 | SDE-2 | SDE-3 |
| C13 | Debt-to-income calculations | financial-analysis | FR-FIN-01, FR-FIN-02, FR-FIN-03 | SDE-1 | SDE-2 |
| C14 | Creditworthiness assessment | credit-assessment | FR-FIN-03, FR-ASM-01 | SDE-2 | SDE-3 |
| C15 | Credit risk scoring | credit-assessment, policies | FR-ASM-01 | SDE-2 | SDE-3 |
| C16 | Probability of default estimation | credit-assessment, models, intelligence | FR-ASM-02, FR-ML-02 | SDE-3 | Principal |
| C17 | Loan eligibility assessment | credit-assessment, products | FR-PRD-01, FR-ASM-01 | SDE-1 | SDE-2 |
| C18 | Loan application management | loan-applications | FR-APP-01, FR-APP-02, FR-APP-03, FR-APP-04 | SDE-1 | SDE-2 |
| C19 | Underwriting workflows | underwriting | FR-UW-01, FR-UW-02, FR-UW-05, FR-NOT-01 | SDE-2 | SDE-2 |
| C20 | Configurable lending policies | policies | FR-POL-01, FR-POL-02, FR-POL-03, FR-UW-08 | SDE-2 | Staff |
| C21 | Approval and rejection workflows | underwriting, loan-applications | FR-APP-02, FR-UW-03, FR-UW-04, FR-UW-06, FR-UW-07, FR-UW-08 | SDE-2 | Staff |
| C22 | Repayment behavior prediction | portfolio, models, intelligence | FR-PF-05 | SDE-3 | SDE-3 |
| C23 | Loan portfolio monitoring | portfolio | FR-ASM-03, FR-PF-01, FR-PF-02 | SDE-2 | SDE-3 |
| C24 | Early warning systems | portfolio, notifications | FR-PF-03, FR-NOT-01 | SDE-3 | SDE-3 |
| C25 | Customer risk segmentation | portfolio, reporting | FR-PF-04 | SDE-3 | SDE-3 |
| C26 | Financial analytics and reporting | reporting | FR-RPT-01, FR-RPT-02, FR-RPT-03 | SDE-1 | SDE-2 |
| C27 | Explainable credit decisions | credit-assessment, audit | FR-ASM-02, FR-UW-05, FR-UW-07, FR-ML-02, FR-AUD-03 | SDE-2 | SDE-3 |
| C28 | Model performance monitoring | models | FR-ML-01, FR-ML-03, FR-ML-04 | SDE-3 | Staff |
| C29 | Audit and compliance management | audit | FR-BOR-05, FR-CON-03, FR-APP-03, FR-AUD-01, FR-AUD-02, FR-AUD-03, FR-RPT-03 | SDE-1 | Staff |
| C30 | Enterprise administration | organizations | FR-IAM-08, FR-IAM-12, FR-ORG-02, FR-ORG-03, FR-ORG-04, FR-ORG-05, FR-ORG-06 | SDE-1 | Staff |

Related NFRs per capability are listed in the Capability column of [04 Requirements](04-requirements.md).

**Coverage notes (CX-A.R04, closes PA-F-05):**
- **FR IDs column:** regenerated from the Capability column of 04. It lists exactly the FRs whose 04 Capability column contains that capability.
- **C06 full level:** became Staff, because FR-BOR-05 (data-subject requests, Staff) maps to it.
- **C21 first level stays SDE-2.** Its SDE-1 requirement, FR-APP-02, delivers only the DRAFT, SUBMITTED and WITHDRAWN transitions. Approval and rejection, which C21 is about, start at SDE-2.
- **C24 first level stays SDE-3.** FR-NOT-01 (SDE-2) supplies the notification channel, but early-warning signals themselves (FR-PF-03) start at SDE-3.

## Capabilities

### C01 Organization onboarding and management

- **Description:** A lender registers its organization together with its first owner, configures settings, and invites staff.
- **User value:** A tenant can start working within minutes, without CredX staff touching its data.
- **Primary roles:** ORG_OWNER, ORG_ADMIN.
- **Workflow:** [J1 Tenant registration and setup](03-roles-and-workflows.md).
- **Inputs:**
  - **Registration:** organization name, slug, currency, time zone, owner name, email and password.
  - **Invitation:** email and role.
- **Outputs:** the organization, the owner membership, invitations, and the updated settings.
- **Business rules:**
  1. Registration creates the organization, the user and the ORG_OWNER membership in one transaction (FR-IAM-01).
  2. The slug is unique across CredX; a taken slug returns 409 DUPLICATE.
  3. An invite token is single-use and expires 72 hours after issue (FR-IAM-05).
  4. Currency and time zone cannot change once the first application exists, and the currency not once a loan product or a borrower exists, because their amounts are in it; a change returns 422 BUSINESS_RULE_VIOLATION (FR-ORG-02, NFR-FIN-05).
  5. The last active ORG_OWNER cannot be removed, demoted or deactivated; an attempt returns 422 BUSINESS_RULE_VIOLATION (FR-ORG-05).
  6. The password has at least 12 characters and is not on the bundled breached-password list; otherwise 400 VALIDATION_FAILED.
- **Data touched:** organizations, users, memberships, roles, role_permissions, audit_events.
- **Audit events:** organization.registered, organization.updated, user.invited, invitation.accepted, invitation.revoked, membership.role_changed, user.deactivated.
- **Edge cases and failure behaviour:**
  - The email is already registered: 409 DUPLICATE.
  - Too many registration attempts from one IP: 429 RATE_LIMITED with Retry-After.
  - An expired or reused invite: 404 NOT_FOUND.
  - A failed insert in registration: the whole transaction rolls back and 500 INTERNAL_ERROR is returned with a request id.
- **Dependencies:** C03, C04, C29.
- **Acceptance outline:**
  - Given a new email and a free slug, when the lender registers, then one organization, one user and one ORG_OWNER membership exist, plus one audit event.
  - Given an organization with one application, when ORG_ADMIN changes its currency, then 422 BUSINESS_RULE_VIOLATION is returned.
  - Given an invite older than 72 hours, when it is accepted, then 404 NOT_FOUND is returned and no membership is created.
  - Given one active ORG_OWNER, when that owner is deactivated, then 422 BUSINESS_RULE_VIOLATION is returned.

### C02 Multi-tenant architecture

- **Description:** Every tenant's data is held in shared tables but isolated by organization_id at four layers: token, repository, database and test.
- **User value:** Lenders can trust that no other lender sees their borrowers.
- **Primary roles:** All. PLATFORM_ADMIN has no tenant-data access.
- **Workflow:** All journeys; see [J7](03-roles-and-workflows.md) for the auditor view.
- **Inputs:** an access token whose `org` claim is the only source of the tenant.
- **Outputs:** data scoped to the caller's tenant.
- **Business rules:**
  1. The tenant comes only from the verified token. Any organizationId in a request body or query returns 400 VALIDATION_FAILED.
  2. Every tenant repository query includes organization_id from the request context. A repository scan test fails on any query that is missing it.
  3. Composite foreign keys on (organization_id, x_id) make cross-tenant links impossible in the database.
  4. From SDE-2, row-level security limits every tenant table to `app.org_id`, set with SET LOCAL inside the transaction.
  5. A request for another tenant's resource id returns 404 NOT_FOUND, never 403, so existence is not revealed.
  6. Every Mongo query goes through a repository that refuses to run without organizationId.
- **Data touched:** all tenant tables and collections.
- **Audit events:** none of its own; every tenant event carries organization_id.
- **Edge cases and failure behaviour:**
  - A missing tenant context in a repository call throws before any query runs, and the request returns 500 INTERNAL_ERROR.
  - A pooled connection must never carry `app.org_id` into the next request; SET LOCAL ends with the transaction.
- **Dependencies:** C03.
- **Acceptance outline:**
  - Given tenants A and B with one borrower each, when A's token requests B's borrower id, then 404 NOT_FOUND is returned.
  - Given a POST body containing organizationId, when it is validated, then 400 VALIDATION_FAILED is returned.
  - Given RLS enabled, when a deliberately unscoped query runs as the app role, then it returns only the current tenant's rows.

### C03 Authentication and authorization

- **Description:** Email and password login with short-lived access tokens, rotating refresh tokens, lockout, logout and, from SDE-2, TOTP multi-factor authentication.
- **User value:** Staff sign in securely, and stolen tokens have limited use.
- **Primary roles:** All users.
- **Workflow:** [J9 User lockout and token-reuse detection](03-roles-and-workflows.md).
- **Inputs:** email, password, refresh cookie with the X-CSRF header, and a TOTP code (SDE-2).
- **Outputs:** an access JWT (15 minutes, claims sub, org, sid, rv, jti) and a refresh cookie (httpOnly, Secure, SameSite=Strict, Path=/api/v1/auth).
- **Business rules:**
  1. The access token lifetime is 15 minutes. The refresh token lives 7 days sliding, with a 30-day absolute maximum.
  2. Each refresh rotates the token. Presenting a rotated token revokes its whole family (FR-IAM-03).
  3. Five failed logins within 15 minutes lock the account. While locked, even a correct password returns the same 401 as a wrong one (FR-IAM-04).
  4. Refresh and logout require both the SameSite cookie and the X-CSRF header; without the header they return 403 FORBIDDEN.
  5. Passwords are hashed with argon2id. Refresh tokens are stored only as SHA-256 hashes (NFR-SEC-03).
  6. From SDE-2, ORG_ADMIN and SENIOR_UNDERWRITER cannot get an access token without TOTP (FR-IAM-09; role set under OD-11).
- **Data touched:** users, credentials, refresh_tokens, audit_events.
- **Audit events:** user.login_succeeded, user.login_failed, user.locked, user.logged_out, user.logged_out_all, refresh_token.reuse_detected, mfa.enrolled, mfa.challenge_failed.
- **Edge cases and failure behaviour:**
  - An expired access token returns 401 TOKEN_EXPIRED.
  - Unknown email and wrong password return the same 401 UNAUTHENTICATED.
  - More than 10 auth requests per minute per IP return 429 RATE_LIMITED.
  - Two concurrent refreshes with the same token: one succeeds and the other is treated as reuse.
- **Dependencies:** C01.
- **Acceptance outline:**
  - Given a valid user, when they log in, then the access token expires 15 minutes after issue.
  - Given a rotated refresh token, when it is presented again, then 401 is returned and every token in the family is revoked.
  - Given four failed logins in 10 minutes, when a fifth fails, then the account is locked and an audit event user.locked exists.
  - Given a locked account, when the correct password is supplied, then 401 UNAUTHENTICATED is returned.

### C04 Role-based access control

- **Description:** Permission strings from one catalogue, mapped to system roles (SDE-1) and custom roles (SDE-2), are checked on every route.
- **User value:** Each person can do exactly their job, and nothing more.
- **Primary roles:** ORG_OWNER and ORG_ADMIN manage roles; all users are subject to them.
- **Workflow:** [Permission matrix](03-roles-and-workflows.md).
- **Inputs:** a route's declared permission; the caller's roles and role_version.
- **Outputs:** allow, or 403 FORBIDDEN.
- **Business rules:**
  1. Every non-public route declares `authorize('<permission>')`. A route-table test fails if one does not (FR-IAM-07).
  2. A custom role may contain only catalogue permissions; others return 400 VALIDATION_FAILED (FR-IAM-08).
  3. Any role change bumps role_version, which is part of the permission cache key, so stale permissions are never used.
  4. Authority limits (the maximum approvable amount) are role attributes checked in the underwriting service, not in middleware.
  5. PLATFORM_ADMIN holds no tenant-data permission.
- **Data touched:** roles, role_permissions, memberships; Redis key `perm:{orgId}:{userId}:{roleVersion}`.
- **Audit events:** role.created, role.updated, membership.role_changed.
- **Edge cases and failure behaviour:**
  - The user is in the tenant but lacks the permission: 403 FORBIDDEN.
  - A Redis outage: permissions are read from Postgres, which is slower but correct.
- **Dependencies:** C01, C03.
- **Acceptance outline:**
  - Given a CREDIT_ANALYST, when they call an underwriting decide action, then 403 FORBIDDEN is returned.
  - Given a custom role containing "loans:destroy", when it is saved, then 400 VALIDATION_FAILED is returned.
  - Given a user whose role changed, when they make the next request, then the new permission set applies.

### C05 Borrower onboarding

- **Description:** Analysts create borrowers with identity, contact and employment data. PAN is stored encrypted with a blind index. From SDE-2 a guided wizard covers identity, employment and income, consent, then documents.
- **User value:** One consistent, duplicate-free borrower record per person per lender.
- **Primary roles:** CREDIT_ANALYST.
- **Workflow:** [J2 Borrower onboarding with consent](03-roles-and-workflows.md).
- **Inputs:** type (individual; sole proprietor from SDE-2), full name, date of birth, phone, PAN (for example ABCDE1234F), employment type, and declared income.
- **Outputs:** a borrower record (masked PII in responses without pii:read).
- **Business rules:**
  1. PAN matches the format of five letters, four digits and one letter; otherwise 400 VALIDATION_FAILED. A new date of birth is not in the future on the organization's date, nor more than 130 years ago (no minimum age is set); a saved one may stay.
  2. A PAN is unique per tenant among non-deleted borrowers, through pan_bidx; a duplicate returns 409 DUPLICATE (FR-BOR-02).
  3. A full Aadhaar number is never stored. At most a reference id and its last 4 digits are kept.
  4. PAN is encrypted with AES-256-GCM. Phone is encrypted from SDE-2 at the latest (NFR-SEC-04; level under OD-12).
  5. The wizard cannot reach the documents step without a valid consent (FR-BOR-04).
- **Data touched:** borrowers, borrower_identifiers, audit_events.
- **Audit events:** borrower.created, borrower.updated.
- **Edge cases and failure behaviour:**
  - The same PAN in another tenant is allowed.
  - The same PAN after the earlier borrower was soft-deleted is allowed.
  - An encryption key that is unavailable gives 500 INTERNAL_ERROR, and nothing is stored in plain text.
- **Dependencies:** C02, C04, C07.
- **Acceptance outline:**
  - Given a borrower with PAN ABCDE1234F, when a second borrower with the same PAN is created in the same tenant, then 409 DUPLICATE is returned.
  - Given any created borrower, when the borrowers table is inspected, then no column holds the plain PAN.
  - Given the wizard without consent, when the analyst tries the documents step, then it is blocked.

### C06 Borrower profile management

- **Description:** View, update, search and soft-delete borrowers.
- **User value:** Analysts find and maintain borrowers quickly.
- **Primary roles:** CREDIT_ANALYST; read-only for UNDERWRITER, SENIOR_UNDERWRITER, RISK_MANAGER and AUDITOR.
- **Workflow:** [J2](03-roles-and-workflows.md).
- **Inputs:** borrower id and changes; search by name, phone or exact PAN; cursor and limit.
- **Outputs:** a borrower, or a page with meta.nextCursor.
- **Business rules:**
  1. Delete is soft: deleted_at is set and the borrower disappears from lists (FR-BOR-01).
  2. A borrower with a non-terminal application or an active loan cannot be deleted; an attempt returns 422 BUSINESS_RULE_VIOLATION.
  3. PAN search is an exact match through the blind index; partial PAN search is not supported.
  4. Pagination is by cursor on (created_at, id); offset parameters return 400 VALIDATION_FAILED.
  5. Phone search depends on a phone blind index (OD-12).
- **Data touched:** borrowers, audit_events.
- **Audit events:** borrower.updated, borrower.deleted, pii.unmasked (when a pii:read caller views unmasked values).
- **Edge cases and failure behaviour:**
  - An unknown or foreign id returns 404 NOT_FOUND.
  - A tampered cursor returns 400 VALIDATION_FAILED.
- **Dependencies:** C05.
- **Acceptance outline:**
  - Given a borrower with a DRAFT application, when it is deleted, then 422 BUSINESS_RULE_VIOLATION is returned.
  - Given 30 borrowers, when the list is requested with limit 25, then 25 are returned with a nextCursor that yields the remaining 5.
  - Given a soft-deleted borrower, when the list is requested, then it is absent.

### C07 Consent-based financial data collection

- **Description:** Purpose-bound consent is captured, checked before processing, and can be revoked.
- **User value:** The lender can show that each use of borrower data had consent.
- **Primary roles:** CREDIT_ANALYST.
- **Workflow:** [J2](03-roles-and-workflows.md) and [J8 Consent revocation](03-roles-and-workflows.md).
- **Inputs:** borrower id, purpose (for example statement analysis, credit assessment, monitoring), data categories, valid_from, valid_to and capture method.
- **Outputs:** a consent record and consent_events entries.
- **Business rules:**
  1. A consent is immutable once recorded; there is no update endpoint (FR-CON-01).
  2. Document processing, assessment and rescoring check for a valid consent for their purpose first; none returns 422 BUSINESS_RULE_VIOLATION and nothing is enqueued (FR-CON-02).
  3. A consent is valid when now lies between valid_from and valid_to and it is not revoked.
  4. Revocation stops new processing for that purpose and schedules purge of raw documents per the retention policy. The decision record is kept for audit (FR-CON-03).
- **Data touched:** consents, consent_events (append-only), documents, audit_events.
- **Audit events:** consent.recorded, consent.revoked, consent.purge_scheduled.
- **Edge cases and failure behaviour:**
  - valid_to before valid_from returns 400 VALIDATION_FAILED.
  - Revoking an already revoked consent returns 409 INVALID_STATE_TRANSITION.
  - A job already running when consent is revoked finishes its current step, re-checks consent before writing results, and discards them if the consent is revoked.
- **Dependencies:** C05, C29.
- **Acceptance outline:**
  - Given no consent for statement analysis, when a statement is submitted for processing, then 422 BUSINESS_RULE_VIOLATION is returned and no job exists.
  - Given a valid consent, when it is revoked, then a consent_events row and a scheduled purge exist.
  - Given a revoked consent, when an assessment is requested, then 422 BUSINESS_RULE_VIOLATION is returned.

### C08 Financial document ingestion

- **Description:** PDF and CSV uploads are streamed to GridFS, hashed, and registered in Postgres with a status.
- **User value:** One place for all borrower documents, without duplicates.
- **Primary roles:** CREDIT_ANALYST.
- **Workflow:** [J3 Statement upload and processing](03-roles-and-workflows.md).
- **Inputs:** a multipart file, borrower id, optional application id, and document type hint.
- **Outputs:** a document record. At SDE-1 its status is UPLOADED; from SDE-2 the response is 202 with status QUEUED.
- **Business rules:**
  1. Only PDF or CSV, by extension and magic bytes, at most 20 MB; otherwise 400 VALIDATION_FAILED (FR-DOC-01).
  2. Identical bytes for the same borrower return 409 DUPLICATE, matched on SHA-256.
  3. PDFs containing JavaScript or embedded files are rejected.
  4. The file is written to GridFS first, then the Postgres row in a transaction. Orphan files older than 24 hours are swept nightly.
  5. Status moves forward only, except FAILED to QUEUED on retry (FR-DOC-02).
  6. Content is served only through GET /documents/:id/content with Content-Disposition: attachment.
- **Data touched:** documents; GridFS files and chunks; audit_events.
- **Audit events:** document.uploaded, document.status_changed, document.content_downloaded.
- **Edge cases and failure behaviour:**
  - A GridFS write failure leaves no Postgres row and returns 500 INTERNAL_ERROR.
  - A Postgres failure after the GridFS write leaves an orphan for the sweeper.
  - A foreign borrower id returns 404 NOT_FOUND.
- **Dependencies:** C05, C07 (from SDE-2).
- **Acceptance outline:**
  - Given a 21 MB PDF, when it is uploaded, then 400 VALIDATION_FAILED is returned.
  - Given a PDF already uploaded for this borrower, when it is uploaded again, then 409 DUPLICATE is returned.
  - Given a CSV renamed to .pdf, when it is uploaded, then the magic-byte check fails with 400 VALIDATION_FAILED.

### C09 Bank statement text extraction and processing

- **Description:** A worker extracts text from text-layer PDFs (or reads CSV), classifies the document, parses transactions using templates plus a generic parser, and reconciles balances. Conventional NLP only: no OCR and no generative models.
- **User value:** Twelve months of statements become structured data without manual reading.
- **Primary roles:** CREDIT_ANALYST (triggers); system worker.
- **Workflow:** [J3](03-roles-and-workflows.md).
- **Inputs:** the document file from GridFS.
- **Outputs:** a document_extractions payload, statement_periods, transactions, and the document status.
- **Business rules:**
  1. An image-only PDF ends REJECTED with failure_reason NO_TEXT_LAYER (FR-DOC-03).
  2. A statement period is reconciled only if opening balance plus credits minus debits equals the closing balance to the paisa (FR-DOC-05).
  3. Processing is retried 3 times with exponential backoff; it then ends FAILED, goes to the dead-letter queue, and notifies the uploader (NFR-REL-02).
  4. The job id is `doc_{documentId}_v{version}`, so a duplicate enqueue of the same document version is a no-op. The move to PROCESSING is a guarded update (WHERE status = 'QUEUED').
  5. Size and page limits and a job timeout protect workers from huge or malicious PDFs.
  6. The extraction payload is written to Mongo before the Postgres status moves to PROCESSED.
- **Data touched:** documents, document_extractions, bank_accounts, statement_periods, transactions, audit_events.
- **Audit events:** document.status_changed, document.rejected.
- **Edge cases and failure behaviour:**
  - The intelligence service is unavailable: the job is retried, then ends FAILED.
  - An unreconciled statement is still PROCESSED, but reconciled is false and the profile is flagged UNRECONCILED.
  - A password-protected PDF is REJECTED. Its reason code is to be defined in the architecture prompts.
- **Dependencies:** C07, C08.
- **Acceptance outline:**
  - Given an image-only PDF, when it is processed, then status is REJECTED with failure_reason NO_TEXT_LAYER.
  - Given a statement whose closing balance is off by one paisa, when it is processed, then reconciled is false.
  - Given the intelligence service down for all retries, when processing runs, then status is FAILED, the job is in the dead-letter queue, and the uploader has a notification.

### C10 Financial data normalization

- **Description:** Parsed rows become normalized transactions with minor-unit amounts, direction, running balance, cleaned description, counterparty and category.
- **User value:** Transactions from any bank look the same downstream.
- **Primary roles:** System; CREDIT_ANALYST for recategorization.
- **Workflow:** [J3](03-roles-and-workflows.md).
- **Inputs:** parsed rows from the intelligence service.
- **Outputs:** transactions rows.
- **Business rules:**
  1. Amounts are converted to integer minor units without floating point; for example "1,23,456.78" becomes 12345678 (FR-TXN-01).
  2. Rules categorize first. The model categorizes next. A model result below the confidence threshold is UNCATEGORIZED (FR-TXN-02).
  3. category_source is one of rule, model or manual.
  4. Recategorization stores the new category with source manual and keeps the original (FR-TXN-03).
  5. Inserts are idempotent on (statement_period_id, line_no).
- **Data touched:** transactions, audit_events.
- **Audit events:** transaction.recategorized.
- **Edge cases and failure behaviour:**
  - An unknown category on PATCH returns 400 VALIDATION_FAILED.
  - Recategorizing a foreign transaction returns 404 NOT_FOUND.
- **Dependencies:** C09.
- **Acceptance outline:**
  - Given a parsed amount "1,23,456.78", when it is normalized, then amount_minor is 12345678.
  - Given a low-confidence model category, when it is stored, then the category is UNCATEGORIZED.
  - Given a recategorization, when the transaction is read, then both the new and the original category are available.

### C11 Income and expense analysis

- **Description:** Builds income (median and volatility) and expense-by-category figures from transactions into an immutable profile snapshot.
- **User value:** Underwriters see verified income, not just declared income.
- **Primary roles:** CREDIT_ANALYST (creates); UNDERWRITER (reads).
- **Workflow:** [J4 Application to recommendation](03-roles-and-workflows.md).
- **Inputs:** transactions of the borrower's processed documents.
- **Outputs:** a financial_profiles row plus a financial_analyses payload.
- **Business rules:**
  1. Monthly income is the median of monthly credits categorized as salary or business; volatility is the coefficient of variation (FR-FIN-03).
  2. A profile is immutable; recomputation creates version n+1 linked to its input_document_ids (FR-FIN-04).
  3. The Mongo analysis payload is written first, and the snapshot stores its SHA-256.
  4. The profile records reconciliation status; any unreconciled input marks it UNRECONCILED.
- **Data touched:** financial_profiles, financial_analyses, audit_events.
- **Audit events:** financial_profile.created.
- **Edge cases and failure behaviour:**
  - No processed document for the borrower returns 422 BUSINESS_RULE_VIOLATION.
  - Months with no income count as zero-income months in volatility.
  - A hash mismatch on read is reported as an integrity error.
- **Dependencies:** C10.
- **Acceptance outline:**
  - Given the golden statement fixture, when a profile is built, then every metric equals its expected value.
  - Given profile version 1, when it is recomputed, then version 2 exists and version 1 is unchanged.
  - Given one unreconciled input document, when a profile is built, then it is flagged UNRECONCILED.

### C12 Cash flow analysis

- **Description:** Net cash flow, average and minimum balance and bounce count (SDE-2), plus a 3-month forecast from SDE-3.
- **User value:** Shows whether the borrower can carry a new EMI month by month.
- **Primary roles:** UNDERWRITER, RISK_MANAGER.
- **Workflow:** [J4](03-roles-and-workflows.md) and [J6](03-roles-and-workflows.md).
- **Inputs:** transactions and the profile.
- **Outputs:** cash-flow metrics in the profile, and a forecast with its model version.
- **Business rules:**
  1. Net cash flow per month is credits minus debits, in minor units.
  2. Average and minimum balance use end-of-day balances.
  3. Bounce count counts transactions categorized as bounce charges.
  4. The forecast always computes the seasonal-naive and moving-average baseline; a learned model is served only if it beats the baseline on MAE and MAPE (FR-FIN-05).
- **Data touched:** financial_profiles, financial_analyses, inference_records (forecast, SDE-3).
- **Audit events:** financial_profile.created.
- **Edge cases and failure behaviour:**
  - Fewer than 3 months of history: the forecast is not produced and the reason is shown.
  - Model unavailable: the baseline forecast is served and flagged.
- **Dependencies:** C11.
- **Acceptance outline:**
  - Given a fixture with two bounce charges, when the profile is built, then bounce_count is 2.
  - Given a candidate forecast with worse MAE than the baseline, when the forecast is served, then it comes from the baseline.
  - Given 2 months of history, when a forecast is requested, then none is produced and the reason is returned.

### C13 Debt-to-income calculations

- **Description:** Stateless EMI, amortization and DTI calculators (SDE-1), plus DTI inside the profile (SDE-2).
- **User value:** Exact, explainable affordability figures.
- **Primary roles:** CREDIT_ANALYST, UNDERWRITER, SENIOR_UNDERWRITER, RISK_MANAGER.
- **Workflow:** [J4](03-roles-and-workflows.md).
- **Inputs:** principal (minor units, string), annual rate (6-decimal string), tenure in months; income and obligations.
- **Outputs:** EMI, total interest, an amortization schedule, and DTI as a decimal string.
- **Business rules:**
  1. All maths uses decimal.js; no floating-point money (NFR-FIN-01).
  2. Interest is rounded half-even; the last instalment absorbs the residual so principal sums exactly to the loan amount (NFR-FIN-02).
  3. Income of zero or less returns 400 VALIDATION_FAILED.
  4. A zero rate gives EMI equal to principal divided by tenure, with the same residual rule.
  5. Money in JSON is an object `{ amountMinor: "string", currency }`.
- **Data touched:** none (stateless at SDE-1); financial_profiles at SDE-2.
- **Audit events:** none for stateless calculations.
- **Edge cases and failure behaviour:**
  - A tenure of 0 or a negative principal returns 400 VALIDATION_FAILED.
  - A non-string amount returns 400 VALIDATION_FAILED.
- **Dependencies:** none.
- **Acceptance outline:**
  - Given each golden-file case, when the EMI is calculated, then every instalment matches to the paisa.
  - Given any schedule, when principal components are summed, then they equal the loan amount exactly.
  - Given income "0", when DTI is requested, then 400 VALIDATION_FAILED is returned.

### C14 Creditworthiness assessment

- **Description:** Runs the published policy against the profile and application: knock-outs, scorecard, eligibility and reason codes, with the PD model added from SDE-3.
- **User value:** A consistent first view of each application.
- **Primary roles:** System (triggered on submit); CREDIT_ANALYST and RISK_MANAGER may re-run.
- **Workflow:** [J4](03-roles-and-workflows.md).
- **Inputs:** the application, the latest profile version, the active policy version, and the model version (SDE-3).
- **Outputs:** an immutable credit_assessments row and assessment_reasons.
- **Business rules:**
  1. An assessment references exactly one profile snapshot, one policy version and at most one model version, and is immutable.
  2. Knock-out rules (no valid consent, age outside product limits, unreconciled profile) block submission or force REFER; they never produce a final rejection.
  3. A profile flagged UNRECONCILED cannot produce an APPROVE recommendation (NFR-FIN-04).
  4. The recommendation is APPROVE, REFER or DECLINE. It never changes the application to a final state (FR-UW-07).
  5. The same inputs and versions give the same output (NFR-AUD-01).
- **Data touched:** credit_assessments, assessment_reasons, loan_applications (status IN_ASSESSMENT to ASSESSED), application_state_history, audit_events.
- **Audit events:** assessment.completed, assessment.failed, application.state_changed.
- **Edge cases and failure behaviour:**
  - A retryable failure moves IN_ASSESSMENT back to SUBMITTED.
  - No active policy version returns 422 BUSINESS_RULE_VIOLATION.
  - Model unavailable from SDE-3: the assessment completes as "policy only, model unavailable" and is flagged for review.
- **Dependencies:** C11, C15, C20.
- **Acceptance outline:**
  - Given an UNRECONCILED profile, when an assessment runs, then the recommendation is not APPROVE.
  - Given the same profile and policy version, when it is assessed twice, then both outputs are identical.
  - Given an assessment failure, when it is retried, then the application returns to SUBMITTED, not to a final state.

### C15 Credit risk scoring

- **Description:** A policy-driven points scorecard in Node that maps borrower and application attributes to a score, a band and reason codes.
- **User value:** Transparent, tunable scoring without engineering help.
- **Primary roles:** RISK_MANAGER (configures through policy); UNDERWRITER (reads).
- **Workflow:** [J4](03-roles-and-workflows.md).
- **Inputs:** profile metrics, application data, and scorecard bands from the policy version.
- **Outputs:** score, band and reason codes with source SCORECARD.
- **Business rules:**
  1. Points and bands come only from the published policy version used by the assessment.
  2. Every band that contributes points adds a reason code with its weight.
  3. A missing input attribute takes the band the policy defines for missing values; if none is defined, the assessment recommends REFER.
- **Data touched:** credit_assessments, assessment_reasons.
- **Audit events:** assessment.completed.
- **Edge cases and failure behaviour:**
  - Bands with gaps or overlaps are rejected when the policy is saved (400 VALIDATION_FAILED).
- **Dependencies:** C20.
- **Acceptance outline:**
  - Given a policy with three bands, when a profile falls in band 2, then the score and reason code for band 2 are stored.
  - Given overlapping bands, when the policy is saved, then 400 VALIDATION_FAILED is returned.
  - Given a missing attribute without a missing-value band, when the assessment runs, then the recommendation is REFER.

### C16 Probability of default estimation

- **Description:** A calibrated PD from a logistic-regression baseline (XGBoost with monotone constraints only if it beats the baseline), with SHAP reason codes.
- **User value:** A probability-based risk view next to policy reasons.
- **Primary roles:** UNDERWRITER, RISK_MANAGER.
- **Workflow:** [J4](03-roles-and-workflows.md).
- **Inputs:** a feature vector computed from versioned feature definitions.
- **Outputs:** PD, risk grade, model version, and the top 5 SHAP reason codes.
- **Business rules:**
  1. Features use only data timestamped before submitted_at (NFR-ML-05).
  2. Age, gender, religion, caste, location below state level and marital status are never features (NFR-ML-10).
  3. Every inference writes an inference_records row (FR-ML-02).
  4. The model never decides; PD feeds the recommendation only (FR-ASM-02).
  5. Only APPROVED artifacts with a matching SHA-256 are served (FR-ML-04, Staff; before Staff, approval is a documented manual step).
- **Data touched:** inference_records, credit_assessments, assessment_reasons, model_versions.
- **Audit events:** assessment.completed.
- **Edge cases and failure behaviour:**
  - A scoring timeout gives "policy only, model unavailable", flagged for review.
  - An artifact hash mismatch makes the service refuse to load it, and an alert is raised.
- **Dependencies:** C14, C28.
- **Acceptance outline:**
  - Given a scored application, when the assessment is read, then PD, risk grade, model version and five reason codes are present.
  - Given a feature sourced after submitted_at in training data, when the pipeline runs, then the leakage check fails it.
  - Given the scoring service down, when an assessment runs, then it completes as policy-only and is flagged.

### C17 Loan eligibility assessment

- **Description:** Loan products define amount, tenure and rate bounds, fees and eligible borrower types. The assessment computes eligibility and a recommended amount and tenure.
- **User value:** Applications always fit a real product.
- **Primary roles:** ORG_ADMIN (products); CREDIT_ANALYST (applies).
- **Workflow:** [J1](03-roles-and-workflows.md) and [J4](03-roles-and-workflows.md).
- **Inputs:** product definition; application amount and tenure; profile.
- **Outputs:** eligibility, recommended amount and tenure.
- **Business rules:**
  1. A product's minimum must not exceed its maximum for amount, tenure or rate; otherwise 400 VALIDATION_FAILED (FR-PRD-01).
  2. The product code is unique per tenant (409 DUPLICATE).
  3. An application amount outside the product's min/max returns BUSINESS_RULE_VIOLATION (422).
  4. A borrower type not eligible for the product returns 422 BUSINESS_RULE_VIOLATION on submit.
  5. The recommended amount never exceeds the requested amount or the product maximum.
- **Data touched:** loan_products, loan_applications, credit_assessments.
- **Audit events:** product.created, product.updated.
- **Edge cases and failure behaviour:**
  - Deactivating a product with DRAFT applications blocks their submission (422 BUSINESS_RULE_VIOLATION).
- **Dependencies:** C14, C18.
- **Acceptance outline:**
  - Given a product with maximum 10,00,000 rupees, when an application asks for 12,00,000, then 422 BUSINESS_RULE_VIOLATION is returned.
  - Given min amount greater than max amount, when a product is saved, then 400 VALIDATION_FAILED is returned.
  - Given an assessment, when it recommends an amount, then the amount is at most the product maximum.

### C18 Loan application management

- **Description:** Create, list, read and edit (DRAFT only) applications, with an explicit state machine, history and optimistic concurrency.
- **User value:** Every application has one clear, auditable status.
- **Primary roles:** CREDIT_ANALYST; read-only for UNDERWRITER, SENIOR_UNDERWRITER, RISK_MANAGER and AUDITOR.
- **Workflow:** [J4](03-roles-and-workflows.md).
- **Inputs:** borrower, product, amount (minor units, string), tenure, purpose; state actions submit and withdraw; If-Match version.
- **Outputs:** the application with status, version and allowed actions; its state history.
- **Business rules:**
  1. Edits are allowed only in DRAFT; otherwise 409 INVALID_STATE_TRANSITION (FR-APP-01).
  2. Transitions follow application.state-machine.js only. SDE-1 implements DRAFT, SUBMITTED and WITHDRAWN (FR-APP-02).
  3. Each status change writes one application_state_history row in the same transaction (FR-APP-03).
  4. State changes need If-Match. Missing returns 412 PRECONDITION_FAILED; stale returns 409 VERSION_MISMATCH (FR-APP-04).
  5. Submit checks product bounds and, from SDE-2, a valid consent.
  6. reference_no is unique per tenant.
- **Data touched:** loan_applications, application_state_history, audit_events.
- **Audit events:** application.created, application.updated, application.state_changed.
- **Edge cases and failure behaviour:**
  - Withdrawing an already withdrawn application returns 409 INVALID_STATE_TRANSITION.
  - Two concurrent submits with the same version: one succeeds and the other gets 409 VERSION_MISMATCH.
- **Dependencies:** C06, C17.
- **Acceptance outline:**
  - Given a SUBMITTED application, when it is edited, then 409 INVALID_STATE_TRANSITION is returned.
  - Given a DRAFT application at version 3, when submit is sent with If-Match 2, then 409 VERSION_MISMATCH is returned.
  - Given a submit, when the history is read, then one row from DRAFT to SUBMITTED with actor and reason exists.

### C19 Underwriting workflows

- **Description:** A case is created when an assessment completes, queued by product and priority, then claimed, assigned or reassigned. Evidence is shown in one place, and overrides need a justification.
- **User value:** Underwriters work from a queue with all evidence together.
- **Primary roles:** UNDERWRITER, SENIOR_UNDERWRITER.
- **Workflow:** [J5 Underwriting decision](03-roles-and-workflows.md).
- **Inputs:** a case id; claim, assign or return actions; the decision and its justification.
- **Outputs:** case status, assignee, evidence view and notifications.
- **Business rules:**
  1. Exactly one open case per application (FR-UW-01).
  2. Claiming a case claimed by another user returns 409 CONFLICT (FR-UW-02).
  3. A decision that differs from the recommendation needs a justification; without one, 400 VALIDATION_FAILED. It is flagged for review (FR-UW-05).
  4. Assignment, decisions and failures notify the right users in-app (FR-NOT-01).
- **Data touched:** underwriting_cases, underwriting_decisions, notifications, audit_events.
- **Audit events:** underwriting_case.created, underwriting_case.claimed, underwriting_case.assigned, underwriting_decision.override_recorded.
- **Edge cases and failure behaviour:**
  - Assigning to a user without underwriting:decide returns 422 BUSINESS_RULE_VIOLATION.
  - A withdrawn application closes its open case.
- **Dependencies:** C14, C21.
- **Acceptance outline:**
  - Given an assessment completion processed twice, when cases are listed, then exactly one open case exists.
  - Given a case claimed by Meera, when Vikram claims it, then 409 CONFLICT is returned.
  - Given a DECLINE recommendation, when the underwriter approves without justification, then 400 VALIDATION_FAILED is returned.

### C20 Configurable lending policies

- **Description:** Versioned rule sets (knock-outs, scorecard bands, limits, referral triggers, maker-checker threshold) that are drafted, simulated (SDE-3), published and retired.
- **User value:** The risk team changes policy without engineering help, and every decision names its exact version.
- **Primary roles:** ORG_ADMIN (manage), RISK_MANAGER (publish).
- **Workflow:** [J1](03-roles-and-workflows.md).
- **Inputs:** rules JSON validated against the rules schema.
- **Outputs:** a policy version (DRAFT, PUBLISHED or ACTIVE, RETIRED).
- **Business rules:**
  1. The rules JSON is validated against the schema; invalid rules return 400 VALIDATION_FAILED (FR-POL-01).
  2. A published version is immutable; edits return 409 INVALID_STATE_TRANSITION (FR-POL-02).
  3. Exactly one ACTIVE version per policy per product.
  4. Publishing requires policies:publish (RISK_MANAGER); ORG_ADMIN gets 403 FORBIDDEN.
  5. Simulation writes nothing to credit_assessments (FR-POL-03).
  6. Straight-through approval is off by default and enabling it needs RISK_MANAGER approval (FR-UW-08, Staff).
- **Data touched:** policies, policy_versions; Redis `cache:policy:{policyVersionId}`; audit_events.
- **Audit events:** policy_version.created, policy_version.published, policy.simulated.
- **Edge cases and failure behaviour:**
  - Publishing while another version is being published: one succeeds and the other gets 409 CONFLICT.
- **Dependencies:** C04.
- **Acceptance outline:**
  - Given a published version, when it is edited, then 409 INVALID_STATE_TRANSITION is returned.
  - Given ORG_ADMIN, when they publish, then 403 FORBIDDEN is returned.
  - Given a simulation, when it finishes, then credit_assessments has no new rows.

### C21 Approval and rejection workflows

- **Description:** Human decisions (approve, conditionally approve, refer, reject) with reason codes, maker-checker above the threshold, authority limits, and an indicative sanction offer.
- **User value:** Fast decisions with four-eyes control where risk is higher.
- **Primary roles:** UNDERWRITER (maker), SENIOR_UNDERWRITER (checker).
- **Workflow:** [J5](03-roles-and-workflows.md).
- **Inputs:** decision, reason codes, conditions, justification; checker approve or return.
- **Outputs:** an underwriting decision, the application status, and the sanction offer with its schedule.
- **Business rules:**
  1. Every decision has at least one reason code; a conditional approval has at least one condition (FR-UW-03).
  2. An approval above the policy threshold moves the application to PENDING_APPROVAL. A maker-checker approval requires a second user with SENIOR_UNDERWRITER who is not the maker (FR-UW-04).
  3. A decision above the user's authority limit returns 422 BUSINESS_RULE_VIOLATION.
  4. Only a recorded human decision sets APPROVED, CONDITIONALLY_APPROVED or REJECTED (FR-UW-07).
  5. The sanction offer schedule equals the FR-FIN-01 calculation (FR-UW-06).
  6. CONDITIONALLY_APPROVED becomes APPROVED when all conditions are met, or EXPIRED when they are not met in time.
- **Data touched:** underwriting_decisions, decision_conditions, underwriting_cases, loan_applications, application_state_history, audit_events.
- **Audit events:** underwriting_decision.recorded, underwriting_decision.checker_approved, underwriting_decision.returned, sanction_offer.generated, application.state_changed.
- **Edge cases and failure behaviour:**
  - Checker returns the case: PENDING_APPROVAL goes back to IN_UNDERWRITING.
  - The maker tries to check their own case: 422 BUSINESS_RULE_VIOLATION.
  - A stale If-Match: 409 VERSION_MISMATCH.
- **Dependencies:** C19, C20, C13.
- **Acceptance outline:**
  - Given an approval above the threshold by Meera, when Meera approves as checker, then 422 BUSINESS_RULE_VIOLATION is returned.
  - Given the same case, when Vikram (SENIOR_UNDERWRITER) approves, then the application is APPROVED and a sanction offer exists.
  - Given a reject without reason codes, when it is submitted, then 400 VALIDATION_FAILED is returned.
  - Given any APPROVED application, when its history is read, then the change has a human decided_by.

### C22 Repayment behavior prediction

- **Description:** Predicts the probability that a booked loan misses its next instalment, from behavioural features (DPD history, part-payments, payment-date drift).
- **User value:** Collections teams in the lender's own systems can act before a miss.
- **Primary roles:** RISK_MANAGER.
- **Workflow:** [J6 Booking and repayment monitoring](03-roles-and-workflows.md).
- **Inputs:** repayment_events and schedules.
- **Outputs:** a miss probability with its model version per loan.
- **Business rules:**
  1. The baseline is logistic regression on behavioural features; XGBoost is used only if it beats the baseline (FR-PF-05).
  2. Evaluation reports recall at a fixed alert budget.
  3. Features use only events before the prediction date (NFR-ML-05).
  4. Each prediction is stored as an inference record.
- **Data touched:** repayment_events, inference_records, risk_signals.
- **Audit events:** none of its own (inference records are append-only).
- **Edge cases and failure behaviour:**
  - A loan with no instalment due yet gets no prediction.
  - Model unavailable: no prediction, and an alert is raised.
- **Dependencies:** C23, C28.
- **Acceptance outline:**
  - Given a booked loan with history, when the daily job runs, then a miss probability with model version is stored.
  - Given a candidate with lower recall at the alert budget than the baseline, when models are compared, then the baseline remains champion.
  - Given a loan with no due instalment, when the job runs, then no prediction is stored.

### C23 Loan portfolio monitoring

- **Description:** Ingests booking and repayment events from the LMS (SDE-2). From SDE-3 it computes DPD and delinquency buckets daily and supports batch reassessment.
- **User value:** One view of booked-loan health.
- **Primary roles:** RISK_MANAGER; the LMS as an integration.
- **Workflow:** [J6](03-roles-and-workflows.md).
- **Inputs:** HMAC-signed LMS events or CSV.
- **Outputs:** loans, repayment schedules, repayment events, DPD and buckets.
- **Business rules:**
  1. Events are idempotent on external_event_id (FR-PF-01).
  2. The HMAC signature and timestamp window are checked; a failure returns 401 UNAUTHENTICATED.
  3. A loan is created only from an APPROVED application with a booking event, which moves it to BOOKED.
  4. DPD is computed daily in the organization's business time zone (FR-PF-02, NFR-FIN-06).
  5. Batch reassessment never alters earlier assessments (FR-ASM-03).
- **Data touched:** loans, repayment_schedules, repayment_events (append-only), loan_applications, audit_events.
- **Audit events:** lms_event.received, loan.booked, repayment.recorded.
- **Edge cases and failure behaviour:**
  - A booking event for an application that is not APPROVED returns 409 INVALID_STATE_TRANSITION.
  - A repayment for an unknown loan returns 404 NOT_FOUND.
  - An out-of-order repayment is stored and DPD is recomputed.
- **Dependencies:** C21.
- **Acceptance outline:**
  - Given a repayment event sent twice, when both are processed, then one repayment_events row exists.
  - Given a bad signature, when an event arrives, then 401 UNAUTHENTICATED is returned.
  - Given an instalment due on 2026-03-05 and unpaid, when DPD runs on 2026-03-10 (Asia/Kolkata), then DPD is 5.

### C24 Early warning systems

- **Description:** Signals for DPD rise, cash-flow deterioration, anomaly score and PD migration, with alerts to RISK_MANAGER.
- **User value:** The risk team learns of trouble before default.
- **Primary roles:** RISK_MANAGER.
- **Workflow:** [J6](03-roles-and-workflows.md).
- **Inputs:** DPD, profile trends, anomaly scores and PD changes.
- **Outputs:** risk_signals rows and notifications.
- **Business rules:**
  1. Each signal type has a configured threshold, and crossing it raises a signal (FR-PF-03).
  2. The same condition on the same business date raises no duplicate.
  3. Anomaly detection uses robust z-scores as the baseline; Isolation Forest only if it is more precise on injected synthetic anomalies.
  4. A signal stays open until a RISK_MANAGER acknowledges it.
- **Data touched:** risk_signals, notifications, audit_events.
- **Audit events:** risk_signal.raised, risk_signal.acknowledged.
- **Edge cases and failure behaviour:**
  - Acknowledging an already acknowledged signal returns 409 INVALID_STATE_TRANSITION.
- **Dependencies:** C23, C16.
- **Acceptance outline:**
  - Given DPD rising past the threshold, when the job runs, then a signal and a RISK_MANAGER notification exist.
  - Given the same condition re-evaluated the same day, when the job reruns, then no duplicate signal exists.
  - Given an acknowledged signal, when it is acknowledged again, then 409 INVALID_STATE_TRANSITION is returned.

### C25 Customer risk segmentation

- **Description:** Groups the portfolio into risk segments: rule-based grades from PD bands as the baseline, and k-means as a candidate chosen by silhouette score and business review.
- **User value:** Risk managers see where exposure concentrates.
- **Primary roles:** RISK_MANAGER.
- **Workflow:** [J6](03-roles-and-workflows.md).
- **Inputs:** PD, behavioural and profile features.
- **Outputs:** a segment per loan; segment dashboards.
- **Business rules:**
  1. Every booked loan belongs to exactly one segment (FR-PF-04).
  2. Segment stability and bad-rate separation are reported for each version.
  3. Protected attributes are never segmentation inputs (NFR-ML-10).
- **Data touched:** loans, inference_records, reporting read models.
- **Audit events:** none of its own.
- **Edge cases and failure behaviour:**
  - A loan with no PD falls in an "unscored" segment and is listed.
- **Dependencies:** C16, C23.
- **Acceptance outline:**
  - Given a scored portfolio, when segmentation runs, then each loan has exactly one segment.
  - Given the segment view, when it is opened, then count, exposure and DPD distribution per segment are shown.
  - Given a loan without PD, when segmentation runs, then it appears in the unscored segment.

### C26 Financial analytics and reporting

- **Description:** A dashboard (basic at SDE-1, full at SDE-2) and asynchronous CSV reports with expiring download links.
- **User value:** Managers see pipeline, approval rate, turnaround and DPD without spreadsheets.
- **Primary roles:** All tenant roles (dashboard); RISK_MANAGER (reports).
- **Workflow:** [J6](03-roles-and-workflows.md).
- **Inputs:** report type and filters.
- **Outputs:** dashboard figures; a CSV file.
- **Business rules:**
  1. Figures are scoped to the caller's tenant (FR-RPT-01).
  2. Report generation is asynchronous; POST returns 202 with a report id (FR-RPT-02).
  3. The download link expires and returns 404 NOT_FOUND after expiry.
  4. Reporting never writes business data; it reads through query services.
  5. Exported PII is masked unless the requester has pii:read.
- **Data touched:** report_jobs, read models; files in GridFS.
- **Audit events:** report.requested, report.downloaded.
- **Edge cases and failure behaviour:**
  - A failed report job is marked failed and notifies the requester.
  - A foreign report id returns 404 NOT_FOUND.
- **Dependencies:** C18, C23.
- **Acceptance outline:**
  - Given tenants A and B, when A opens the dashboard, then only A's counts appear.
  - Given a report request, when it is posted, then 202 and a report id are returned.
  - Given an expired link, when it is used, then 404 NOT_FOUND is returned.

### C27 Explainable credit decisions

- **Description:** Every recommendation and decision carries reason codes from POLICY, SCORECARD, MODEL or UNDERWRITER, and the dossier shows all of them.
- **User value:** Underwriters, borrowers' queries and auditors get a plain-language "why".
- **Primary roles:** UNDERWRITER, AUDITOR.
- **Workflow:** [J5](03-roles-and-workflows.md) and [J7](03-roles-and-workflows.md).
- **Inputs:** assessment reasons, SHAP contributions, underwriter reasons.
- **Outputs:** a list of reason codes with source, text and weight.
- **Business rules:**
  1. Every assessment has at least one reason code (FR-ASM-01).
  2. A model-influenced assessment stores the top 5 adverse SHAP contributions, mapped to plain language through a versioned dictionary (NFR-ML-02).
  3. Every human decision has reason codes, and an override has a justification (FR-UW-03, FR-UW-05).
  4. Reason code text comes from the dictionary version recorded with the assessment.
- **Data touched:** assessment_reasons, inference_records, underwriting_decisions.
- **Audit events:** assessment.completed, underwriting_decision.recorded.
- **Edge cases and failure behaviour:**
  - A SHAP code missing from the dictionary is stored with its raw code and flagged; it is never dropped.
- **Dependencies:** C14, C16, C21.
- **Acceptance outline:**
  - Given a model-influenced assessment, when it is read, then five reason codes with plain-language text are present.
  - Given an override, when the dossier is opened, then the justification appears beside the recommendation.
  - Given an unknown SHAP code, when it is stored, then it is kept and flagged.

### C28 Model performance monitoring

- **Description:** A model registry, drift monitoring (PSI) and outcome-based performance tracking, plus the approval workflow at Staff level.
- **User value:** The risk team knows when a model stops being trustworthy.
- **Primary roles:** RISK_MANAGER.
- **Workflow:** [J6](03-roles-and-workflows.md).
- **Inputs:** model artifacts and metadata, inference records, and outcomes.
- **Outputs:** model_versions, model_metrics, and drift alerts.
- **Business rules:**
  1. A model version needs artifact and data hashes, git commit, feature list and metrics (FR-ML-01).
  2. PSI is computed daily on the top 10 features and the score. Above 0.25 it raises an alert and a review task, never a retrain (FR-ML-03).
  3. Before Staff, approval is a documented manual step; at Staff only APPROVED models serve (FR-ML-04).
  4. Lifecycle: CANDIDATE, then validated, then APPROVED.
- **Data touched:** model_versions, model_metrics, inference_records, notifications.
- **Audit events:** model_version.registered, model_version.approved, drift.alert_raised.
- **Edge cases and failure behaviour:**
  - Approving a model without a fairness report at Principal level returns 422 BUSINESS_RULE_VIOLATION.
  - A drift job failure raises an alert.
- **Dependencies:** C16.
- **Acceptance outline:**
  - Given a registration missing training_data_sha256, when it is submitted, then 400 VALIDATION_FAILED is returned.
  - Given a PSI of 0.3 on a feature, when the drift job runs, then an alert and a review task exist and no training job is started.
  - Given a CANDIDATE model at Staff level, when scoring loads it, then it is refused.

### C29 Audit and compliance management

- **Description:** An append-only, hash-chained audit trail per organization; integrity verification; decision dossiers; consent and retention controls documented without compliance claims.
- **User value:** Auditors can prove months later who did what, under which rules.
- **Primary roles:** AUDITOR, ORG_OWNER.
- **Workflow:** [J7 Auditor reconstructs a decision](03-roles-and-workflows.md).
- **Inputs:** audited actions from every module.
- **Outputs:** audit_events, a verification result, and a dossier view or export.
- **Business rules:**
  1. Every security-relevant and financial action writes one audit event in the same transaction (FR-AUD-01, NFR-FIN-07).
  2. audit_events is append-only; UPDATE or DELETE raise an error (NFR-AUD-02).
  3. From SDE-2 each event stores prev_hash and hash per organization; verification reports the first broken seq (FR-AUD-02).
  4. Before and after values are PII-redacted.
  5. The dossier shows inputs, versions, reasons, human actions and audit events (FR-AUD-03).
- **Data touched:** audit_events, plus reads across modules for the dossier.
- **Audit events:** audit.chain_verified, dossier.exported.
- **Edge cases and failure behaviour:**
  - Concurrent writes in one organization must not create duplicate seq values; the unique (organization_id, seq) constraint rejects a duplicate and the write is retried.
- **Dependencies:** all capabilities.
- **Acceptance outline:**
  - Given an untouched chain, when it is verified, then the result is intact.
  - Given one row altered directly in the database, when it is verified, then the first broken seq is reported.
  - Given a rolled-back borrower update, when audit_events is read, then no event for it exists.

### C30 Enterprise administration

- **Description:** Organization settings, user lifecycle, custom roles, suspension and offboarding (SDE-2), and platform-admin break-glass (Staff).
- **User value:** Lenders run their own tenant; CredX staff operate the platform without reading borrower data.
- **Primary roles:** ORG_OWNER, ORG_ADMIN, PLATFORM_ADMIN.
- **Workflow:** [J1](03-roles-and-workflows.md).
- **Inputs:** settings, user role changes, deactivation, suspension and break-glass requests.
- **Outputs:** updated organization, memberships, roles and grants.
- **Business rules:**
  1. Users of a suspended organization cannot log in (401), and existing tokens get 401 on their next request (FR-ORG-03).
  2. Offboarding follows the retention policy (NFR-PRIV-01).
  3. PLATFORM_ADMIN has no tenant-data permission; break-glass is time-boxed and every use is audited (FR-ORG-04).
  4. The last ORG_OWNER cannot be removed (FR-ORG-05).
  5. Deactivating a member revokes only that member's refresh tokens in this organization. Their sessions in other organizations are unchanged (CX-A.R07).
- **Data touched:** organizations, memberships, roles, role_permissions, refresh_tokens, audit_events.
- **Audit events:** organization.suspended, organization.offboarded, user.deactivated, break_glass.granted, break_glass.used.
- **Edge cases and failure behaviour:**
  - Suspending an already suspended organization returns 409 INVALID_STATE_TRANSITION.
  - A break-glass request without a reason returns 400 VALIDATION_FAILED.
- **Dependencies:** C01, C04.
- **Acceptance outline:**
  - Given a suspended organization, when a member logs in, then 401 UNAUTHENTICATED is returned.
  - Given a deactivated user, when their refresh token is used, then 401 is returned.
  - Given an expired break-glass grant, when PLATFORM_ADMIN reads a borrower, then 403 FORBIDDEN is returned.

## Audit event catalogue (proposed)

These are proposed `entity.action` names referenced above. FR-AUD-01 requires each to be written in the same transaction as its action. Final names are fixed at implementation and must not change afterwards.

| Area | Events |
|---|---|
| Organization and users | organization.registered, organization.updated, organization.suspended, organization.offboarded, user.invited, invitation.accepted, invitation.revoked, membership.role_changed, user.deactivated, user.reactivated, role.created, role.updated |
| Authentication | user.login_succeeded, user.login_failed, user.locked, user.logged_out, user.logged_out_all, refresh_token.reuse_detected, user.password_changed, user.password_reset_link_created, user.password_reset, mfa.enrolled, mfa.challenge_failed |
| Borrowers and consent | borrower.created, borrower.updated, borrower.deleted, pii.unmasked, consent.recorded, consent.revoked, consent.expired, consent.purge_scheduled |
| Documents and transactions | document.uploaded, document.status_changed, document.rejected, document.content_downloaded, transaction.recategorized, financial_profile.created |
| Products and policies | product.created, product.updated, policy_version.created, policy_version.updated, policy_version.published, policy_version.retired, policy_version.discarded, policy.simulated |
| Applications and assessment | application.created, application.updated, application.state_changed, assessment.completed, assessment.failed |
| Underwriting | underwriting_case.created, underwriting_case.claimed, underwriting_case.assigned, underwriting_case.referred, underwriting_case.cancelled, underwriting_decision.recorded, underwriting_decision.checker_approved, underwriting_decision.returned, underwriting_decision.override_recorded, sanction_offer.generated |
| Portfolio | lms_event.received, loan.booked, repayment.recorded, risk_signal.raised, risk_signal.acknowledged |
| Models | model_version.registered, model_version.validated, model_version.approved, model_version.rejected, model_version.retired, drift.alert_raised |
| Audit, reports and platform | audit.chain_verified, dossier.exported, report.requested, report.downloaded, break_glass.granted, break_glass.used |
