# Privacy and consent

This document inventories the personal and financial data CredX holds, how consent governs its use, how long it is kept, how data-subject requests are handled, how it is encrypted, and how CredX's controls line up with the Indian regulatory context.

- **Part of:** the [security architecture](../architecture/11-security-architecture.md). Derived from blueprint sections 7 and 10 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [07 Database architecture](../architecture/07-database-architecture.md), [Multi-tenancy](../architecture/multi-tenancy.md), [Threat model](threat-model.md).
- **Requirements:** FR-CON-01 to FR-CON-03, FR-BOR-02, FR-BOR-05, NFR-SEC-04, NFR-SEC-08, NFR-SEC-11, NFR-PRIV-01.
- **Roles assumed (to confirm with legal counsel):** the lender is the data fiduciary for its borrowers, and CredX processes data on the lender's instructions as a data processor.

**No legal advice and no compliance claim:** nothing here is legal advice, and CredX claims no regulatory compliance.

## Data inventory

**Classifications:**
- **Public:** no harm if disclosed.
- **Internal:** CredX or tenant operational data.
- **Confidential:** financial or business data of a tenant or borrower.
- **Restricted-PII:** directly identifying or sensitive personal data, encrypted or masked.

**Retention:** values refer to the [retention schedule](#retention-schedule).

| Store | Table or collection | Field | Classification | Encryption | Masking in API and logs | Retention | Lawful purpose |
|---|---|---|---|---|---|---|---|
| PG | users | email | Restricted-PII | No (needed for login lookup) | Shown to org admins; redacted in logs | R-STAFF | Staff account administration |
| PG | users | full_name | Confidential | No | Not logged | R-STAFF | Staff account administration |
| PG | users | password_hash | Restricted (credential) | One-way argon2id hash | Never returned or logged | R-STAFF | Authentication |
| PG | user_mfa_factors (SDE-2) | secret_enc (the design name users.mfa_secret_enc) | Restricted (credential) | AES-256-GCM | Never returned after enrolment | R-STAFF | Authentication |
| PG | user_mfa_recovery_codes (SDE-2) | code_hash | Restricted (credential) | One-way argon2id hash | Never returned after creation | R-STAFF | Authentication |
| PG | refresh_tokens, invitations, password_reset_tokens | token_hash | Restricted (credential) | One-way SHA-256 | Never returned | Until expiry plus 30 days | Authentication |
| PG | password_reset_tokens, platform audit chain | created_by, reason | Confidential | No | Never returned by the API | R-AUDIT | Accountability of the operator |
| PG | invitations | email | Restricted-PII | No | Redacted in logs | R-STAFF | Staff onboarding |
| PG | refresh_tokens, audit_events | ip, user_agent | Confidential | No | Not returned except to auditors | R-AUDIT | Security monitoring, repudiation evidence |
| PG | borrowers | full_name, full_name_normalized | Restricted-PII | No (needed for search) | Not logged | R-DERIVED | Credit assessment of the applicant |
| PG | borrowers | date_of_birth | Restricted-PII | No (needed for age knock-outs) | Not logged | R-DERIVED | Credit assessment |
| PG | borrowers | pan_enc | Restricted-PII | AES-256-GCM, tenant data key | Masked `XXXXXX234F` unless pii:read | R-DERIVED | Identity and duplicate detection |
| PG | borrowers | pan_bidx | Restricted-PII (derived) | HMAC-SHA256, blind-index key | Never returned | R-DERIVED | Duplicate detection, exact search |
| PG | borrowers | pan_last4 | Confidential | No | Used for masked display | R-DERIVED | Masked display |
| PG | borrowers | phone_enc | Restricted-PII | AES-256-GCM | Last 4 digits unless pii:read | R-DERIVED | Contact |
| PG | borrowers | phone_bidx | Restricted-PII (derived) | HMAC-SHA256 | Never returned | R-DERIVED | Exact search (OD-12) |
| PG | borrowers | phone_last4 | Confidential | No | Used for masked display | R-DERIVED | Masked display |
| PG | borrowers | employment_type, declared_monthly_income_minor | Confidential | No | Not logged | R-DERIVED | Credit assessment |
| PG | borrower_identifiers (SDE-2) | reference_enc, last4 | Restricted-PII | AES-256-GCM for reference; never a full Aadhaar number | Last 4 only | R-DERIVED | Identity verification reference |
| PG | documents | original_filename | Confidential (may contain a name) | No | Not logged | R-RAW | Document management |
| PG | bank_accounts (SDE-2) | account_no_enc, account_no_bidx | Restricted-PII | AES-256-GCM; HMAC-SHA256 | Last 4 digits unless pii:read | R-DERIVED | Statement attribution |
| PG | transactions (SDE-2) | description_clean, counterparty | Confidential (may contain names) | No | Not logged; never in Kafka | R-DERIVED | Income and expense analysis |
| PG | transactions (SDE-2) | amounts, dates, balances, category | Confidential | No | Not logged | R-DERIVED | Income and expense analysis |
| PG | financial_profiles, credit_assessments, underwriting_decisions (SDE-2) | Figures, reasons, justification | Confidential | No | Justification never in Kafka | R-DECISION | Credit decision and audit |
| PG | consents, consent_events (SDE-2) | Purpose, categories, validity, capture method | Confidential | No | Not logged | R-DECISION | Evidence of consent |
| PG | audit_events | before, after (PII-redacted) | Confidential | No (PII redacted before storage) | Auditors only | R-AUDIT | Accountability |
| Mongo | GridFS `documents` | File bytes (statements) | Restricted-PII | Storage-level only (encryption at rest is a deployment decision, Staff) | Served only as an authorized attachment | R-RAW | Statement analysis under consent |
| Mongo | document_extractions (SDE-2) | Raw text, raw descriptions, account numbers | Restricted-PII | As above | Never returned in bulk; never logged | R-RAW | Statement analysis under consent |
| Mongo | financial_analyses (SDE-2) | Monthly series, categories | Confidential | As above | Not logged | R-DERIVED | Profile evidence |
| Kafka | All topics (SDE-3) | Ids, money, dates, categories, codes | Confidential | Transport inside the cluster | No names, PAN, phone, account numbers or descriptions | Topic retention, 7 to 30 days | Downstream processing |
| Logs | All processes | requestId, orgId, userId, route, status | Internal | Not applicable | Redaction list below | R-LOGS | Operations and security |
| Backups | All stores | Copies of the above | As the source | Backup encryption (Staff decision) | Not applicable | R-BACKUP | Disaster recovery |

## Consent model

| Purpose | Covers | Data categories (examples) | Checked by | Level |
|---|---|---|---|---|
| STATEMENT_ANALYSIS | Processing uploaded statements into transactions and profiles | Bank statements, transactions, account details | documents (upload for processing, reprocess), transactions, financial-analysis | SDE-2 |
| CREDIT_ASSESSMENT | Running policy, scorecard and model on an application | Profile, application, declared income and obligations | loan-applications (submit), credit-assessment | SDE-2 |
| PORTFOLIO_MONITORING | Rescoring, DPD signals and anomaly detection on a booked loan | Repayment events, profile, transactions | portfolio, credit-assessment (batch), models | SDE-2 (checks), SDE-3 (monitoring) |

**Consent record and validity:**
- **Fields:** a consent records purpose, data categories, `valid_from`, `valid_to`, capture method (for example signed form, in-branch, recorded digital consent) and the capturing user.
- **Immutability:** a consent is immutable once recorded. Status changes are appended to `consent_events` (FR-CON-01).
- **Validity:** a consent is valid when it is ACTIVE and the current instant lies between `valid_from` and `valid_to`.
- **Checks:** checked in the service layer before each processing step, by `consents.assertValidConsent(borrowerId, purpose)` (FR-CON-02). Jobs re-check before writing results.

**On revocation (FR-CON-03):**
1. New processing for that purpose returns `422 BUSINESS_RULE_VIOLATION`, and queued jobs stop.
2. A `consent.purge` job is scheduled. It deletes raw documents and extraction payloads for the purpose, and derived data that is not needed to evidence a decision, per the retention schedule.
3. Decision records, assessments, consent records and audit events are kept for the audit retention period, because they evidence what was done while consent was valid.
4. Applications in underwriting stay open for a human decision, and the underwriter sees that consent was revoked.

## Retention schedule

**All periods are placeholders, to be confirmed per tenant legal advice before Staff level (NFR-PRIV-01).** A tenant's own retention policy can override these defaults within CredX's configured bounds.

| Code | Data | Default period (to be confirmed per tenant legal advice) | Deletion mechanism |
|---|---|---|---|
| R-RAW | Raw documents (GridFS) and extraction payloads | 180 days after the final decision on the related applications, or on consent revocation | consent.purge and the maintenance retention job |
| R-DERIVED | Borrowers, transactions, profiles, analyses | 8 years after the last decision (configurable) | Retention job; borrower soft delete first |
| R-DECISION | Assessments, decisions, conditions, sanction offers, consents | 8 years after the decision (configurable) | Retention job |
| R-AUDIT | Audit events, application state history | 8 years (configurable); never shortened by consent revocation | Retention job after the period; the hash chain is re-anchored |
| R-STAFF | Staff user accounts | While active, plus 1 year after deactivation | Anonymisation job (audit references keep the user id) |
| R-LOGS | Application logs | 90 days | Log platform retention (deployment) |
| R-BACKUP | Backups | 35 days rolling | Backup tooling (Staff) |

## Data-subject requests (DPDP Act 2023)

Requests come to the lender, the data fiduciary, which handles grievances. CredX gives the lender the tools to answer them. Each request is recorded and audited.

| Request | Workflow | Limits |
|---|---|---|
| Access | An ORG_ADMIN or ORG_OWNER exports the borrower's data: borrower record, consents, documents list, profile, decisions and their reason codes. The export is PII-unmasked only for a holder of pii:read, and audited. | Internal security data (audit IP addresses of staff) is excluded |
| Correction | Borrower fields are corrected through the normal update path, with audit before and after values. PAN cannot be edited: create a corrected borrower and soft-delete the wrong one. Historical decisions are not rewritten; they record what was known at the time. | Immutable records (assessments, decisions, audit) are not altered |
| Erasure | Borrower soft delete, then purge of raw documents and derived data not needed to evidence a decision. Identifying fields in kept records are minimised where the law and the lender's retention policy allow. | Records under audit or regulatory retention are kept until their period ends; the requester is told which and why (lender communication) |

The full workflow, including deadlines and verification of the requester, is FR-BOR-05 at Staff level.

## Encryption and keys

| Item | Design | Level |
|---|---|---|
| Field encryption | AES-256-GCM with a random 96-bit nonce per value, using Node's built-in `crypto`. Stored format: version byte, key id, nonce, ciphertext, authentication tag. Fields: PAN, phone, account numbers, identifier references, MFA secrets, LMS HMAC secrets. | SDE-1 (PAN, phone), SDE-2 (others) |
| Envelope encryption | Each organization has its own data-encryption key (DEK): 256-bit random, generated at registration and stored wrapped (AES-256-GCM) by the **master key** in `organizations.dek_wrapped` with `dek_key_id`. The master key comes from a Kubernetes Secret (an environment variable in development) and is never stored in the database. Unwrapped DEKs are cached in process memory for a short time (target 5 minutes). | SDE-1 |
| Blind index | HMAC-SHA256 with a **separate** blind-index master key. The per-tenant blind-index key is derived with HKDF-SHA256 using the organization id, so equal PANs in different tenants have different indexes. Inputs are normalized first (upper-case PAN; E.164 phone). | SDE-1 |
| Master key rotation (designed SDE-2, drilled Staff) | Add the new master key with a new key id. Re-wrap every organization's DEK (a small table). Remove the old key after verification. Field ciphertexts are untouched. | SDE-2, Staff |
| Tenant DEK rotation | Generate a new DEK; re-encrypt that tenant's encrypted fields in batches (each value records its key id, so old and new values coexist); destroy the old DEK when no value uses it. | Staff drill |
| Blind-index key rotation | Requires recomputing every blind index from decrypted values. This is planned only after a suspected compromise, as a batch with dual indexes during the switch. | Staff drill |
| Key compromise: what it means | **Master key:** every DEK can be unwrapped, so every encrypted field is exposed to whoever also has the database; rotate immediately and treat it as a breach. **One tenant's DEK:** only that tenant's fields. **Blind-index key:** attackers holding the database can test guesses of PAN or phone values against indexes, because the PAN space is small; rotate and re-index. **JWT signing key:** tokens can be forged; rotate (RS256 with kid at Staff makes this routine). | Runbook at Staff |

## Logging redaction

**Mechanism:**
- **No bodies:** pino-http **never logs request or response bodies**. Its serializers keep only method, sanitized URL, status, duration and ids (CX-A.R03, PA-F-11).
- **pino `redact`:** removes these exact paths, with censor `"[REDACTED]"`. They protect headers and any object a module logs explicitly.
- **URL serializer:** the request URL is passed through a serializer that removes query strings on `/borrowers` and `/auth` routes.
- **Why both:** tokens and PII never travel in URLs by design ([Authentication](../architecture/authentication.md)), so this is a second line of defence.

```text
req.headers.authorization
req.headers.cookie
req.headers["x-csrf"]
res.headers["set-cookie"]
req.body.password
req.body.newPassword
req.body.owner.password
req.body.token
req.body.mfaToken
req.body.code
req.body.recoveryCode
req.body.pan
req.body.phone
req.body.accountNumber
req.body.fullName
req.body.dateOfBirth
req.body.owner.fullName
*.password
*.passwordHash
*.pan
*.phone
*.accountNumber
*.fullName
*.dateOfBirth
*.accessToken
*.refreshToken
*.token
*.secret
*.totpSecret
*.dek
err.response.data
```

**Test (NFR-SEC-11, SDE-1):**
1. Run the borrower journey (register, log in, create a borrower named "Asha Example" born 1990-01-01 with the fake PAN ABCDE1234F and phone +91 90000 00000, search, refresh, log out) with logs captured in memory.
2. Assert that the captured output contains none of the PAN, the phone digits, the borrower name "Asha Example", the date of birth 1990-01-01, the password, any refresh token or the access token.
3. Assert that every log line is valid JSON with requestId.

The test fails if a new field leaks one of these values.

## Regulatory alignment

**Alignment notes, not legal advice; no compliance is claimed.**

The areas follow the DPDP Act 2023 and the RBI Digital Lending Directions as the assumed context (OD-05). Every row must be confirmed with each lender's legal counsel.

| Obligation area | CredX control | Evidence planned | Gap |
|---|---|---|---|
| Consent and purpose limitation | Purpose-bound, immutable consent checked before every processing step; revocation stops processing (FR-CON-01 to FR-CON-03) | Consent tests at SDE-2; dossier shows the consent used | The consent notice wording and capture are the lender's responsibility |
| Data minimisation | Kafka carries no direct identifiers; Python receives only what each computation needs; full Aadhaar never stored; protected attributes never model features | No-PII topic scan (SDE-3); schema reviews | Borrower names and dates of birth are stored unencrypted for search and age rules |
| Storage limitation | Retention schedule with automated purge (NFR-PRIV-01) | Retention job tests with clock fixtures (Staff) | Periods are placeholders until confirmed per tenant |
| Security safeguards | Four-layer tenant isolation, field encryption, hashed tokens, MFA, audit trail, redaction ([controls catalogue](../architecture/11-security-architecture.md)) | Gate security evidence at every level | Malware scanning, mTLS and WAF are open gaps ([Threat model](threat-model.md)) |
| Breach notification readiness | Audit trail and logs to reconstruct what was accessed; incident runbook (CX-A.06 and Staff) | Runbook exercise at Principal level | The notification process belongs to the lender as data fiduciary; CredX's duty to inform the lender must be set in the contract |
| Grievance handling | Data-subject request tooling (FR-BOR-05) | Workflow test at Staff | Grievance officer and process are a **lender responsibility**, noted here |
| Data localisation | Deployment can be placed in an Indian region; no data leaves the cluster except to the lender's own systems and the chosen email provider | Deployment record (Staff) | A **deployment choice**, not enforced by code; the email provider's region must be checked |
| Audit trail | Append-only, hash-chained audit of every security-relevant and financial action; decision dossier (FR-AUD-01 to FR-AUD-03) | Chain verification at SDE-2 | External anchoring of the chain is a Staff decision |

## Related ADRs

- [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md): Shared-schema multi-tenancy
- [ADR-0004](../adr/0004-postgres-system-of-record-mongo-payloads.md): PostgreSQL system of record, MongoDB payloads
