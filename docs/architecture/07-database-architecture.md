# 07 Database architecture (A7)

This document specifies how CredX stores data across PostgreSQL, MongoDB and Redis. It gives full column-level specifications for every SDE-1 table, so the SDE-1 migrations can be written directly from it.

- **Source:** derived from blueprint section 7 and ADR-002 to ADR-005 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:**
  - [06 Domain model](06-domain-model.md): owners and state machines.
  - [Financial data architecture](financial-data-architecture.md): money, rounding and dates.
  - [08 API architecture](08-api-architecture.md).
  - [04 Requirements](../product/04-requirements.md).

**Store roles:**
- **PostgreSQL 16:** the system of record for every fact a decision depends on.
- **MongoDB 7:** holds file bytes (GridFS) and large or variably shaped payloads that Postgres rows point to.
- **Redis 7:** holds only data that can be rebuilt.
- **One owner per entity:** each entity has exactly one owning store; other stores hold references only.

## Store ownership map

| Entity | Owner store | Copies elsewhere | Consistency rule |
|---|---|---|---|
| Users, memberships, roles, invitations | Postgres | Permission set cached in Redis (TTL 5 min) | Cache key includes role_version; any role change bumps it, so a stale entry is never read |
| Borrowers, consents | Postgres | None | Strong (single transaction with the audit event) |
| Document record (status, links, hash, consent) | Postgres `documents` | None | Strong |
| Document file bytes and file-level metadata | Mongo GridFS bucket `documents` | `documents.storage_ref` | File written first, then the Postgres row in a transaction. A nightly sweeper deletes orphan files older than 24 hours. |
| Extraction output (pages, raw lines, parser diagnostics) | Mongo `document_extractions` | `documents.extraction_ref` | Written by the processing job before the Postgres status moves to PROCESSED |
| Normalized transactions | Postgres `transactions` | None | Inserted in one transaction per statement period, idempotent on (statement_period_id, line_no) |
| Financial profile summary | Postgres `financial_profiles` | None | Immutable snapshot |
| Detailed analysis (monthly series, category breakdowns) | Mongo `financial_analyses` | `financial_profiles.analysis_ref` and `analysis_sha256` | Written before the Postgres snapshot; the snapshot stores its hash, which is checked on read |
| Policies, applications, assessments, cases, loans, schedules, repayments | Postgres | None | Strong |
| Audit events | Postgres `audit_events` (append-only) | None | Same transaction as the change it records (NFR-FIN-07) |
| Model artifacts | Versioned volume `/models/{name}/{version}` | `model_versions.artifact_sha256` | The service refuses to load an artifact whose hash does not match |
| Rate limits, idempotency locks, job queues, caches | Redis | None | Can be lost. The idempotency source of truth is Postgres `idempotency_keys` (SDE-2). |

## PostgreSQL conventions

| Convention | Rule |
|---|---|
| Primary keys | `id UUID`, UUIDv7 (time-ordered), generated in the application with the approved `uuid` package. No database-generated keys. |
| Tenant column | Every tenant table has `organization_id UUID NOT NULL` (FR-ORG-01). |
| Composite keys | Every tenant table has `UNIQUE (organization_id, id)`. Every reference to another tenant table is a composite foreign key `(organization_id, x_id) REFERENCES x (organization_id, id)`. A row in tenant A can therefore never point at a row in tenant B. |
| Actor columns | `created_by`, `uploaded_by` and similar columns reference `memberships (organization_id, user_id)`, which proves the actor belongs to the tenant. |
| Money | `<name>_minor BIGINT` plus a `currency CHAR(3)` column in the same row, with `CHECK (<name>_minor >= 0)` where negative values make no sense (NFR-FIN-01, NFR-FIN-05). |
| Rates | `NUMERIC(9,6)` annual rates. |
| Ratios | `NUMERIC(7,4)` (DTI). |
| Dates and instants | Business dates are `DATE` in the organization's business time zone; instants are `TIMESTAMPTZ` stored in UTC (NFR-FIN-06). |
| Timestamps | Every table has `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Mutable tables also have `updated_at` (set by trigger `trg_<table>_set_updated_at`) and `version INT NOT NULL DEFAULT 1` for optimistic locking (FR-APP-04). |
| Status columns | `TEXT` with a `CHECK (status IN (...))` constraint. No Postgres enums, because CHECK constraints are simpler to migrate. |
| Append-only tables | audit_events, application_state_history, repayment_events, consent_events and inference_records have a `BEFORE UPDATE OR DELETE` trigger calling `forbid_update_delete()`, which raises an error (NFR-AUD-02). |
| Encrypted PII | `<name>_enc BYTEA` holds AES-256-GCM ciphertext (version byte, key id, nonce, ciphertext, tag). `<name>_bidx BYTEA` holds HMAC-SHA256 (32 bytes) for exact-match lookup. `<name>_last4` holds the last four characters for masked display without decryption. |
| Naming | snake_case; plural table names; `<table>_pkey` for primary keys; `uq_<table>_<cols>` unique; `fk_<table>_<target>` foreign keys; `ck_<table>_<rule>` checks; `idx_<table>_<cols>` indexes; `trg_<table>_<purpose>` triggers. |
| Extensions | `citext` (case-insensitive email). It is part of the PostgreSQL distribution, not a new dependency. |
| ORM | None. knex query builder only (blueprint dependency register). |

**Exceptions to the tenant-column rule:**
- **organizations:** the row is the tenant itself.
- **users:** global, because one person can hold memberships in more than one organization (OD-13).
- **roles:** system roles have `organization_id NULL`. That is why `memberships.role_id` uses a plain foreign key plus a tenant-check trigger.
- **role_permissions:** a child of roles.
- **audit_chain_heads:** one row per audit chain.

Each of these is listed in its table specification.

## SDE-1 table specifications

**Applies to every table below:**
- `created_at`, `updated_at` and `version` follow the conventions above and are listed only where their meaning differs.
- An "FR" column ties each table to its requirements.

### organizations

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| id | UUID | no | (app UUIDv7) | Tenant id; the value of `organization_id` everywhere else |
| name | TEXT | no | | Display name |
| legal_name | TEXT | yes | | Registered legal name (FR-ORG-02) |
| slug | TEXT | no | | URL-safe unique handle, used at login when a user has several organizations |
| registration_identifiers | JSONB | no | `'{}'` | For example company and regulator registration numbers; validated by Zod |
| currency | CHAR(3) | no | `'INR'` | Operating currency (OD-05, NFR-FIN-05) |
| time_zone | TEXT | no | `'Asia/Kolkata'` | IANA zone for business dates (NFR-FIN-06) |
| status | TEXT | no | `'ACTIVE'` | ACTIVE, SUSPENDED, OFFBOARDING, OFFBOARDED (FR-ORG-03) |
| financial_settings_locked_at | TIMESTAMPTZ | yes | | Set on the first application; afterwards currency and time zone are immutable |
| dek_wrapped | BYTEA | no | | Tenant data-encryption key, AES-256-GCM-wrapped by the master key (added CX-A.05; [Privacy and consent](../security/privacy-and-consent.md)) |
| dek_key_id | TEXT | no | | Id of the master key that wrapped dek_wrapped (rotation support) |
| default_policy_id | UUID | yes | | SDE-2: references policies (FR-ORG-02) |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `organizations_pkey (id)`.
- **Unique:** `uq_organizations_slug (slug)`.
- **Foreign keys:** none at SDE-1. `fk_organizations_default_policy` is added at SDE-2.
- **CHECK constraints:**
  - `ck_organizations_slug_format`: `slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'`.
  - `ck_organizations_currency`: `currency ~ '^[A-Z]{3}$'`; the API accepts only ISO 4217 codes with two decimals.
  - `ck_organizations_status`: `status IN ('ACTIVE','SUSPENDED','OFFBOARDING','OFFBOARDED')`.
- **Triggers:** `trg_organizations_lock_financial_settings` raises an error if currency or time_zone changes while financial_settings_locked_at is set. This is the database backstop for FR-ORG-02. The IANA zone is validated by the application.
- **Indexes:** the slug unique index serves the login lookup by slug.
- **Append-only:** no. Tenant column: not applicable; this row is the tenant.

### users

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| id | UUID | no | | User id |
| email | CITEXT | no | | Login email, case-insensitive |
| full_name | TEXT | no | | |
| password_hash | TEXT | no | | argon2id encoded hash (memory 19 MiB, iterations 2, parallelism 1) (NFR-SEC-03) |
| status | TEXT | no | `'ACTIVE'` | ACTIVE, DISABLED (platform-level; per-tenant deactivation is on memberships) |
| failed_login_count | INT | no | `0` | Failures in the current window (FR-IAM-04) |
| first_failed_login_at | TIMESTAMPTZ | yes | | Start of the 15-minute failure window |
| locked_until | TIMESTAMPTZ | yes | | Lockout end |
| last_login_at | TIMESTAMPTZ | yes | | |
| password_changed_at | TIMESTAMPTZ | no | `now()` | |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `users_pkey (id)`.
- **Unique:** `uq_users_email (email)`.
- **Foreign keys:** none.
- **CHECK constraints:**
  - `ck_users_status`: `status IN ('ACTIVE','DISABLED')`.
  - `ck_users_failed_login_count`: `failed_login_count >= 0`.
  - `ck_users_password_hash_argon2id`: `password_hash LIKE '$argon2id$%'`.
- **Indexes:** the email unique index serves login.
- **Append-only:** no. Tenant column: none, because users are global (OD-13). Tenant access is always through memberships.

### memberships

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | Tenant |
| id | UUID | no | | |
| user_id | UUID | no | | Member |
| role_id | UUID | no | | One role per membership at SDE-1 |
| role_version | INT | no | `1` | Bumped on any change to this membership's role or that role's permissions; it is part of the permission cache key and the JWT `rv` claim. A stale rv returns 401 TOKEN_EXPIRED (FR-IAM-11). This is the "users.role_version" of the security design, held per membership because users can belong to several organizations (OD-13). |
| status | TEXT | no | `'ACTIVE'` | ACTIVE, DEACTIVATED |
| invited_by | UUID | yes | | Inviting user (NULL for the registering owner) |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `memberships_pkey (id)`.
- **Unique:**
  - `uq_memberships_organization_id_id (organization_id, id)`.
  - `uq_memberships_organization_id_user_id (organization_id, user_id)`.
- **Foreign keys:**
  - `fk_memberships_organizations (organization_id) → organizations (id)`.
  - `fk_memberships_users (user_id) → users (id)`.
  - `fk_memberships_roles (role_id) → roles (id)`.
  - `fk_memberships_invited_by (organization_id, invited_by) → memberships (organization_id, user_id)`.
- **CHECK constraints:** `ck_memberships_status`: `status IN ('ACTIVE','DEACTIVATED')`.
- **Triggers:** `trg_memberships_role_tenant` rejects a role_id unless `roles.organization_id IS NULL OR roles.organization_id = memberships.organization_id`. This is needed because system roles are shared, so a composite foreign key is not possible.
- **Indexes:**
  - `idx_memberships_user_id (user_id)`: at login, finds a user's organizations.
  - `idx_memberships_organization_id_role_id (organization_id, role_id) WHERE status = 'ACTIVE'`: counts active ORG_OWNERs (FR-ORG-05) and bumps role_version when a role changes.
  - `idx_memberships_organization_id_created_at_id (organization_id, created_at, id)`: GET /users pagination.
- **Append-only:** no.

### roles

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| id | UUID | no | | |
| organization_id | UUID | yes | | NULL for system roles; set for custom roles (SDE-2, FR-IAM-08) |
| name | TEXT | no | | For example ORG_OWNER, CREDIT_ANALYST |
| is_system | BOOLEAN | no | `false` | |
| description | TEXT | yes | | |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `roles_pkey (id)`.
- **Unique:** `uq_roles_organization_id_name UNIQUE NULLS NOT DISTINCT (organization_id, name)`. This needs PostgreSQL 15 or later, so that two system roles cannot share a name.
- **Foreign keys:** `fk_roles_organizations (organization_id) → organizations (id)`.
- **CHECK constraints:**
  - `ck_roles_system_scope`: `(is_system AND organization_id IS NULL) OR (NOT is_system AND organization_id IS NOT NULL)`.
  - `ck_roles_name_format`: `name ~ '^[A-Z][A-Z0-9_]{2,63}$'`.
- **Indexes:** the unique index serves role lookup by name.
- **Reference data:** the seven tenant system roles (ORG_OWNER, ORG_ADMIN, CREDIT_ANALYST, UNDERWRITER, SENIOR_UNDERWRITER, RISK_MANAGER, AUDITOR) and their permissions are inserted by a migration, not by a dev seed, because production needs them. PLATFORM_ADMIN is not a tenant role: it lives in a separate platform catalogue at Staff level (FR-ORG-04).
- **Append-only:** no. Tenant column: nullable by design (see exceptions).

### role_permissions

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| role_id | UUID | no | | |
| permission | TEXT | no | | A string from the permission catalogue in `packages/contracts` |
| created_at | TIMESTAMPTZ | no | `now()` | |

- **Primary key:** `role_permissions_pkey (role_id, permission)`. It also serves loading a role's permissions.
- **Foreign keys:** `fk_role_permissions_roles (role_id) → roles (id) ON DELETE CASCADE`.
- **CHECK constraints:** `ck_role_permissions_format`: `permission ~ '^[a-z-]+:[a-z-]+$'`. Membership in the catalogue is checked by the service, plus a test that every stored permission exists in the catalogue.
- **Append-only:** no. Tenant column: inherited from its role (see exceptions).

### refresh_tokens

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | Tenant of the session |
| id | UUID | no | | |
| user_id | UUID | no | | |
| family_id | UUID | no | | All tokens rotated from one login (FR-IAM-03) |
| token_hash | BYTEA | no | | SHA-256 of the 256-bit token; the raw token is never stored (NFR-SEC-03) |
| expires_at | TIMESTAMPTZ | no | | Sliding expiry, 7 days from issue |
| family_expires_at | TIMESTAMPTZ | no | | Absolute expiry, 30 days from the family's first login |
| replaced_by | UUID | yes | | Set when rotated; presenting a token with replaced_by set is reuse |
| revoked_at | TIMESTAMPTZ | yes | | |
| revoked_reason | TEXT | yes | | LOGOUT, LOGOUT_ALL, REUSE_DETECTED, USER_DEACTIVATED, ORG_SUSPENDED, PASSWORD_RESET, PASSWORD_CHANGED |
| ip | INET | yes | | Client IP at issue |
| user_agent | TEXT | yes | | |
| created_at | TIMESTAMPTZ | no | `now()` | Issue time |

- **Primary key:** `refresh_tokens_pkey (id)`.
- **Unique:**
  - `uq_refresh_tokens_token_hash (token_hash)`: the refresh lookup.
  - `uq_refresh_tokens_organization_id_id (organization_id, id)`.
- **Foreign keys:**
  - `fk_refresh_tokens_memberships (organization_id, user_id) → memberships (organization_id, user_id)`.
  - `fk_refresh_tokens_replaced_by (organization_id, replaced_by) → refresh_tokens (organization_id, id)`.
- **CHECK constraints:**
  - `ck_refresh_tokens_hash_length`: `octet_length(token_hash) = 32`.
  - `ck_refresh_tokens_expiry`: `expires_at <= family_expires_at`.
  - `ck_refresh_tokens_revoked_reason`: `revoked_reason IS NULL OR revoked_reason IN (...)`.
  - `ck_refresh_tokens_revoked_pair`: `(revoked_at IS NULL) = (revoked_reason IS NULL)`.
- **Indexes:**
  - `idx_refresh_tokens_family_id (family_id)`: revokes a whole family on reuse.
  - `idx_refresh_tokens_organization_id_user_id_active (organization_id, user_id) WHERE revoked_at IS NULL`: deactivation, which revokes only that organization's sessions of the member (CX-A.R07).
  - `idx_refresh_tokens_user_id_active (user_id) WHERE revoked_at IS NULL`: logout-all and password reset, where the user acts on their own sessions in every organization.
- **Append-only:** no (revocation updates rows). Expired rows are purged by a scheduled job 30 days after family_expires_at.

### invitations

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| email | CITEXT | no | | Invitee email |
| role_id | UUID | no | | Role granted on acceptance |
| token_hash | BYTEA | no | | SHA-256 of the 256-bit single-use token |
| invited_by | UUID | no | | |
| expires_at | TIMESTAMPTZ | no | | created_at + 72 hours (FR-IAM-05) |
| accepted_at | TIMESTAMPTZ | yes | | |
| accepted_user_id | UUID | yes | | |
| revoked_at | TIMESTAMPTZ | yes | | Set when re-invited or cancelled |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `invitations_pkey (id)`.
- **Unique:**
  - `uq_invitations_organization_id_id (organization_id, id)`.
  - `uq_invitations_token_hash (token_hash)`: the accept lookup.
  - `uq_invitations_organization_id_email_pending (organization_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL`: one pending invite per email per tenant. A re-invite revokes the old one in the same transaction.
- **Foreign keys:**
  - `fk_invitations_organizations (organization_id) → organizations (id)`.
  - `fk_invitations_invited_by (organization_id, invited_by) → memberships (organization_id, user_id)`.
  - `fk_invitations_roles (role_id) → roles (id)`, with the same tenant-check trigger as memberships.
  - `fk_invitations_accepted_user (accepted_user_id) → users (id)`.
- **CHECK constraints:**
  - `ck_invitations_hash_length`: `octet_length(token_hash) = 32`.
  - `ck_invitations_expiry`: `expires_at <= created_at + interval '72 hours'`.
  - `ck_invitations_single_outcome`: `NOT (accepted_at IS NOT NULL AND revoked_at IS NOT NULL)`.
- **Indexes:** `idx_invitations_organization_id_created_at_id (organization_id, created_at, id)`: the pending invitation list.
- **Append-only:** no.

### borrowers

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| type | TEXT | no | `'INDIVIDUAL'` | INDIVIDUAL; SOLE_PROPRIETOR accepted from SDE-2 (FR-BOR-01) |
| full_name | TEXT | no | | |
| full_name_normalized | TEXT | no | | Lower-case, collapsed spaces; used for prefix search |
| date_of_birth | DATE | no | | |
| pan_enc | BYTEA | no | | **Encrypted** PAN, AES-256-GCM (FR-BOR-02) |
| pan_bidx | BYTEA | no | | **Blind index** of the normalized PAN, HMAC-SHA256 with a per-tenant key |
| pan_last4 | CHAR(4) | no | | Masked display, for example `XXXXXX234F` |
| phone_enc | BYTEA | yes | | **Encrypted** phone (E.164) |
| phone_bidx | BYTEA | yes | | **Blind index** of the phone, for exact-match search (OD-12, recommended) |
| phone_last4 | CHAR(4) | yes | | Masked display |
| enc_key_id | TEXT | no | | Identifier of the key that encrypted this row's fields (rotation support) |
| employment_type | TEXT | no | | SALARIED, SELF_EMPLOYED, UNEMPLOYED, RETIRED, OTHER |
| declared_monthly_income_minor | BIGINT | yes | | Declared income (FR-FIN-02 input) |
| currency | CHAR(3) | no | | Organization currency |
| status | TEXT | no | `'ACTIVE'` | ACTIVE, DELETED |
| deleted_at | TIMESTAMPTZ | yes | | Soft delete |
| created_by | UUID | no | | |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `borrowers_pkey (id)`.
- **Unique:**
  - `uq_borrowers_organization_id_id (organization_id, id)`.
  - `uq_borrowers_organization_id_pan_bidx (organization_id, pan_bidx) WHERE deleted_at IS NULL`: duplicate PAN detection (FR-BOR-02) and exact PAN search.
- **Foreign keys:**
  - `fk_borrowers_organizations (organization_id) → organizations (id)`.
  - `fk_borrowers_created_by (organization_id, created_by) → memberships (organization_id, user_id)`.
- **CHECK constraints:**
  - `ck_borrowers_type`.
  - `ck_borrowers_employment_type`.
  - `ck_borrowers_status_deleted`: `(status = 'DELETED') = (deleted_at IS NOT NULL)`.
  - `ck_borrowers_pan_bidx_length`: `octet_length(pan_bidx) = 32`.
  - `ck_borrowers_pan_last4`: `pan_last4 ~ '^[0-9]{3}[A-Z]$'`.
  - `ck_borrowers_phone_last4`: `phone_last4 ~ '^[0-9]{4}$'`.
  - `ck_borrowers_income`: `declared_monthly_income_minor >= 0`.
  - `ck_borrowers_currency`.
- **Indexes:**
  - `idx_borrowers_organization_id_full_name_normalized (organization_id, full_name_normalized text_pattern_ops) WHERE deleted_at IS NULL`: name prefix search (FR-BOR-03).
  - `idx_borrowers_organization_id_phone_bidx (organization_id, phone_bidx) WHERE deleted_at IS NULL`: exact phone search (OD-12).
  - `idx_borrowers_organization_id_created_at_id (organization_id, created_at DESC, id DESC) WHERE deleted_at IS NULL`: list pagination.
- **Not stored:** Aadhaar numbers are never stored here; at most a reference id and last 4 digits, in `borrower_identifiers` (SDE-2).
- **Append-only:** no.

### loan_products

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| code | TEXT | no | | Short code, unique per tenant |
| name | TEXT | no | | |
| description | TEXT | yes | | |
| currency | CHAR(3) | no | | Must equal the organization currency (service check, NFR-FIN-05) |
| min_amount_minor | BIGINT | no | | |
| max_amount_minor | BIGINT | no | | |
| min_tenure_months | INT | no | | |
| max_tenure_months | INT | no | | |
| min_annual_rate | NUMERIC(9,6) | no | | |
| max_annual_rate | NUMERIC(9,6) | no | | |
| processing_fee_rate | NUMERIC(9,6) | no | `0` | Fee as a fraction of the amount |
| processing_fee_flat_minor | BIGINT | no | `0` | Flat fee |
| eligible_borrower_types | TEXT[] | no | `'{INDIVIDUAL}'` | |
| status | TEXT | no | `'ACTIVE'` | ACTIVE, INACTIVE |
| created_by | UUID | no | | |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `loan_products_pkey (id)`.
- **Unique:**
  - `uq_loan_products_organization_id_id`.
  - `uq_loan_products_organization_id_code (organization_id, code)` (FR-PRD-01; a duplicate returns 409 DUPLICATE).
- **Foreign keys:**
  - `fk_loan_products_organizations`.
  - `fk_loan_products_created_by (organization_id, created_by) → memberships (organization_id, user_id)`.
- **CHECK constraints:**
  - `ck_loan_products_amounts`: `min_amount_minor > 0 AND min_amount_minor <= max_amount_minor`.
  - `ck_loan_products_tenure`: `min_tenure_months >= 1 AND min_tenure_months <= max_tenure_months`.
  - `ck_loan_products_rates`: `min_annual_rate >= 0 AND min_annual_rate <= max_annual_rate`.
  - `ck_loan_products_fees`: `processing_fee_rate >= 0 AND processing_fee_flat_minor >= 0`.
  - `ck_loan_products_borrower_types`: `cardinality(eligible_borrower_types) >= 1 AND eligible_borrower_types <@ ARRAY['INDIVIDUAL','SOLE_PROPRIETOR']`.
  - `ck_loan_products_code_format`: `code ~ '^[A-Z0-9_-]{2,32}$'`.
  - `ck_loan_products_status`.
- **Indexes:** `idx_loan_products_organization_id_status_created_at (organization_id, status, created_at, id)`: product list and the active-product picker.
- **Append-only:** no.

### loan_applications

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| reference_no | TEXT | no | | Human reference, for example `APP-202612-7KQ2M9XA`, generated by the service and retried on collision |
| borrower_id | UUID | no | | |
| product_id | UUID | no | | |
| amount_minor | BIGINT | no | | Requested amount |
| currency | CHAR(3) | no | | |
| tenure_months | INT | no | | |
| purpose | TEXT | no | | Free text, at most 500 characters |
| status | TEXT | no | `'DRAFT'` | One of the 12 states in the [state machine](06-domain-model.md) |
| version | INT | no | `1` | Optimistic lock; ETag value (FR-APP-04) |
| policy_version_id | UUID | yes | | SDE-2: policy version recorded at assessment (FR-POL-02) |
| submitted_at | TIMESTAMPTZ | yes | | |
| decided_at | TIMESTAMPTZ | yes | | SDE-2 |
| created_by | UUID | no | | |
| created_at, updated_at | | no | | Standard |

- **Primary key:** `loan_applications_pkey (id)`.
- **Unique:**
  - `uq_loan_applications_organization_id_id`.
  - `uq_loan_applications_organization_id_reference_no (organization_id, reference_no)`.
- **Foreign keys:**
  - `fk_loan_applications_borrowers (organization_id, borrower_id) → borrowers (organization_id, id)`.
  - `fk_loan_applications_loan_products (organization_id, product_id) → loan_products (organization_id, id)`.
  - `fk_loan_applications_created_by (organization_id, created_by) → memberships (organization_id, user_id)`.
  - `fk_loan_applications_policy_versions` is added at SDE-2.
- **CHECK constraints:**
  - `ck_loan_applications_amount`: `amount_minor > 0`.
  - `ck_loan_applications_tenure`: `tenure_months > 0`.
  - `ck_loan_applications_status`: the 12 states from the blueprint machine, even though SDE-1 uses three. This avoids a constraint migration later.
  - `ck_loan_applications_purpose_length`: `char_length(purpose) <= 500`.
  - `ck_loan_applications_submitted_at`: `status IN ('DRAFT','WITHDRAWN') OR submitted_at IS NOT NULL`.
  - `ck_loan_applications_currency`.
- **Indexes:**
  - `idx_loan_applications_organization_id_status_created_at_id (organization_id, status, created_at DESC, id DESC)`: application list filtered by status (hot query 1) and the dashboard counts per state (FR-RPT-01).
  - `idx_loan_applications_organization_id_created_at_id (organization_id, created_at DESC, id DESC)`: unfiltered list.
  - `idx_loan_applications_organization_id_borrower_id (organization_id, borrower_id)`: the borrower's applications and the borrower deletion guard (non-terminal applications).
- **Append-only:** no.

### application_state_history

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| application_id | UUID | no | | |
| from_status | TEXT | yes | | NULL only for the create row |
| to_status | TEXT | no | | |
| action | TEXT | no | | create, submit, withdraw, and later actions from the state machine |
| reason | TEXT | yes | | Required for withdraw and for every underwriting action |
| actor_type | TEXT | no | | USER, SYSTEM, INTEGRATION |
| actor_id | UUID | yes | | Set when actor_type = USER |
| request_id | UUID | yes | | Correlates with logs and audit_events |
| application_version | INT | no | | Application version after this change |
| at | TIMESTAMPTZ | no | `now()` | |

- **Primary key:** `application_state_history_pkey (id)`.
- **Unique:** `uq_application_state_history_organization_id_id`.
- **Foreign keys:**
  - `fk_application_state_history_loan_applications (organization_id, application_id) → loan_applications (organization_id, id)`.
  - `fk_application_state_history_actor (organization_id, actor_id) → memberships (organization_id, user_id)`.
- **CHECK constraints:**
  - `ck_application_state_history_statuses`: both statuses are among the 12 states.
  - `ck_application_state_history_create`: `(from_status IS NULL) = (action = 'create')`.
  - `ck_application_state_history_actor`: `actor_type <> 'USER' OR actor_id IS NOT NULL`.
- **Indexes:** `idx_application_state_history_organization_id_application_id_at (organization_id, application_id, at, id)`: GET /loan-applications/{id}/history and the dossier.
- **Append-only:** **yes**, through `trg_application_state_history_append_only` (NFR-AUD-02, FR-APP-03).

### documents

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| organization_id | UUID | no | | |
| id | UUID | no | | |
| borrower_id | UUID | no | | |
| application_id | UUID | yes | | Optional link (FR-DOC-01) |
| type | TEXT | no | `'UNCLASSIFIED'` | BANK_STATEMENT, SALARY_SLIP, ITR, OTHER, UNCLASSIFIED (hint at upload; classified at SDE-2) |
| status | TEXT | no | `'UPLOADED'` | UPLOADED, QUEUED, PROCESSING, PROCESSED, FAILED, REJECTED (FR-DOC-02) |
| content_type | TEXT | no | | application/pdf or text/csv, from magic bytes |
| original_filename | TEXT | no | | At most 255 characters; never logged (may contain a name) |
| sha256 | CHAR(64) | no | | Lower-case hex of the file bytes |
| size_bytes | BIGINT | no | | |
| page_count | INT | yes | | PDF pages (SDE-2) |
| has_text_layer | BOOLEAN | yes | | SDE-2 |
| storage_ref | TEXT | no | | GridFS file id |
| extraction_ref | TEXT | yes | | `document_extractions` id (SDE-2) |
| consent_id | UUID | yes | | SDE-2: consent used for processing |
| processing_attempt | INT | no | `0` | SDE-2: attempt that holds the PROCESSING claim |
| failure_reason | TEXT | yes | | NO_TEXT_LAYER, ENCRYPTED_PDF, PAGE_LIMIT_EXCEEDED, UNSUPPORTED_LAYOUT, CONSENT_REVOKED, PROCESSING_ERROR |
| uploaded_by | UUID | no | | |
| created_at, updated_at, version | | no | | Standard |

- **Primary key:** `documents_pkey (id)`.
- **Unique:**
  - `uq_documents_organization_id_id`.
  - `uq_documents_organization_id_borrower_id_sha256 (organization_id, borrower_id, sha256)`: duplicate rejection (409 DUPLICATE).
- **Foreign keys:**
  - `fk_documents_borrowers (organization_id, borrower_id) → borrowers (organization_id, id)`.
  - `fk_documents_loan_applications (organization_id, application_id) → loan_applications (organization_id, id)`. MATCH SIMPLE, so it is skipped when application_id is NULL.
  - `fk_documents_uploaded_by (organization_id, uploaded_by) → memberships (organization_id, user_id)`.
  - `fk_documents_consents` is added at SDE-2.
- **CHECK constraints:**
  - `ck_documents_status`.
  - `ck_documents_type`.
  - `ck_documents_content_type`: `content_type IN ('application/pdf','text/csv')`.
  - `ck_documents_size`: `size_bytes > 0 AND size_bytes <= 20971520` (20 MB).
  - `ck_documents_sha256`: `sha256 ~ '^[0-9a-f]{64}$'`.
  - `ck_documents_failure_reason`: `failure_reason IS NULL OR (status IN ('FAILED','REJECTED') AND failure_reason IN (...))`.
  - `ck_documents_filename_length`.
- **Indexes:**
  - `idx_documents_organization_id_borrower_id_created_at (organization_id, borrower_id, created_at DESC, id DESC)`: GET /borrowers/{id}/documents.
  - `idx_documents_organization_id_application_id (organization_id, application_id) WHERE application_id IS NOT NULL`: an application's documents.
  - `idx_documents_status_updated_at (status, updated_at) WHERE status IN ('QUEUED','PROCESSING','FAILED')`: the stuck-job and operations sweep (SDE-2; a platform-level query run by the worker).
- **Append-only:** no.

### audit_events

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| id | UUID | no | | |
| organization_id | UUID | yes | | NULL only for platform-scope events: a login attempt for an unknown email, and later platform actions |
| seq | BIGINT | no | | Position in the chain (per organization; one platform chain) |
| at | TIMESTAMPTZ | no | `now()` | |
| actor_type | TEXT | no | | USER, SYSTEM, INTEGRATION, ANONYMOUS |
| actor_id | UUID | yes | | User id when actor_type = USER |
| session_family_id | UUID | yes | | Refresh-token family of the session (repudiation evidence) |
| action | TEXT | no | | `entity.action` name from the [audit event catalogue](../product/02-feature-specification.md) |
| entity_type | TEXT | no | | For example loan_application |
| entity_id | UUID | yes | | |
| before | JSONB | yes | | PII-redacted snapshot before the change |
| after | JSONB | yes | | PII-redacted snapshot after the change |
| request_id | UUID | yes | | |
| ip | INET | yes | | |
| user_agent | TEXT | yes | | |
| prev_hash | BYTEA | yes | | SDE-2: hash of the previous event in the chain |
| hash | BYTEA | yes | | SDE-2: SHA-256 over the canonical event plus prev_hash; NOT NULL for new rows from SDE-2 |

- **Primary key:** `audit_events_pkey (id)`.
- **Unique:**
  - `uq_audit_events_organization_id_seq (organization_id, seq) WHERE organization_id IS NOT NULL`.
  - `uq_audit_events_platform_seq (seq) WHERE organization_id IS NULL`.
- **Foreign keys:** `fk_audit_events_organizations (organization_id) → organizations (id)`. There is deliberately no foreign key on actor_id: audit rows must never block or cascade.
- **CHECK constraints:**
  - `ck_audit_events_actor_type`.
  - `ck_audit_events_actor`: `actor_type <> 'USER' OR actor_id IS NOT NULL`.
  - `ck_audit_events_action_format`: `action ~ '^[a-z_]+\.[a-z_]+$'`.
  - `ck_audit_events_hash_length`: `hash IS NULL OR octet_length(hash) = 32`.
- **Indexes:**
  - `idx_audit_events_organization_id_entity (organization_id, entity_type, entity_id, seq)`: entity history and the dossier (FR-AUD-03).
  - `idx_audit_events_organization_id_at (organization_id, at, id)`: time-range listing (GET /audit-events, SDE-2).
  - The `(organization_id, seq)` unique index serves chain verification in seq order (FR-AUD-02).
- **Append-only:** **yes**, through `trg_audit_events_append_only` (FR-AUD-01, NFR-AUD-02).
- **Writing rules:**
  - Every event is written in the same transaction as the change it records (NFR-FIN-07).
  - Login events for a known user are written into each organization where that user has an active membership, so each tenant's auditors see attempts on their users. An unknown email produces one platform-scope event.

### audit_chain_heads

This supporting table allocates seq per chain without locking the organizations row.

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| chain_key | TEXT | no | | Organization id as text, or `platform` |
| organization_id | UUID | yes | | Set for tenant chains |
| last_seq | BIGINT | no | `0` | |
| last_hash | BYTEA | yes | | SDE-2 |
| updated_at | TIMESTAMPTZ | no | `now()` | |

- **Primary key:** `audit_chain_heads_pkey (chain_key)`.
- **Unique:** `uq_audit_chain_heads_organization_id (organization_id)`.
- **Foreign keys:** `fk_audit_chain_heads_organizations (organization_id) → organizations (id)`.
- **CHECK constraints:** `ck_audit_chain_heads_key`: `(chain_key = 'platform') = (organization_id IS NULL)`.
- **Allocation:** `audit.record` runs `UPDATE audit_chain_heads SET last_seq = last_seq + 1 ... RETURNING last_seq, last_hash` in the caller's transaction. The row lock serializes audit writes per tenant, so seq has no duplicates and no gaps. This serialization is a known throughput limit, to be measured at SDE-3 and reviewed at Staff level.
- **Row creation:** the tenant's row is created at organization registration; the platform row is created by migration.
- **Append-only:** no. Tenant column: nullable by design.

## Later-level tables (summary)

Full specifications are written in the prompts of the level that introduces each table. Rows marked "(added CX-A.03)" are not in the blueprint's table list. They are needed by requirements already catalogued.

| Table | Key columns | Constraints and indexes | Level |
|---|---|---|---|
| borrower_identifiers | organization_id, id, borrower_id, kind (AADHAAR_REF, VOTER_ID, PASSPORT, ...), reference_enc, last4 | Never a full Aadhaar number; composite FK to borrowers | SDE-2 |
| user_mfa_factors (added CX-A.03) | user_id, type TOTP, secret_enc, confirmed_at | One active factor per user (FR-IAM-09). This is the "users.mfa_secret_enc" of the security design, kept in its own table. | SDE-2 |
| user_mfa_recovery_codes (added CX-A.05) | user_id, id, code_hash (argon2id), used_at | 10 per user; regeneration deletes unused codes (FR-IAM-09) | SDE-2 |
| password_reset_tokens (added CX-A.05, built in the last-gaps run) | id, user_id, token_hash (SHA-256), created_by, reason, created_at, expires_at (30 minutes), used_at, revoked_at | Unique token_hash; one open token per user (older ones revoked). Global like users, so no RLS; the API role may read and mark, only the owner role may insert (FR-IAM-10) | SDE-2 |
| mfa_challenges (added CX-A.05) | id, user_id, organization_id, token_hash, expires_at (5 minutes), failed_attempts, used_at | Unique token_hash (FR-IAM-09) | SDE-2 |
| role_authority_limits (added CX-A.03) | organization_id, role_id, max_amount_minor, currency | Unique (organization_id, role_id); per-tenant limits for shared system roles | SDE-2 |
| idempotency_keys | organization_id, key, request_hash, response_status, response_body, expires_at | PK (organization_id, key); expires 24 hours after creation (NFR-FIN-03) | SDE-2 |
| consents, consent_events | organization_id, borrower_id, purpose, data_categories, valid_from, valid_to, capture_method, status | Index (organization_id, borrower_id, purpose, status); consent_events append-only; update trigger allows only status and updated_at on consents | SDE-2 |
| bank_accounts, statement_periods | account_no_enc, account_no_bidx, bank_code, period_start, period_end, opening_balance_minor, closing_balance_minor, reconciled | statement_periods unique (organization_id, document_id) | SDE-2 |
| transactions | organization_id, id, statement_period_id, borrower_id, line_no, txn_date, amount_minor, direction, balance_minor, description_clean, counterparty, category, original_category, category_source, category_confidence | Unique (statement_period_id, line_no); index (organization_id, borrower_id, txn_date) | SDE-2 |
| financial_profiles | organization_id, id, borrower_id, version, as_of, monthly_income_median_minor, income_cv, monthly_obligations_minor, dti NUMERIC(7,4), avg_balance_minor, min_balance_minor, bounce_count, reconciled, analysis_ref, analysis_sha256, analysis_version, code_version, input_document_ids | Unique (organization_id, borrower_id, version); immutable (update trigger) | SDE-2 |
| policies, policy_versions | product_id, version, status, rules JSONB (schema-validated), published_by, published_at | One ACTIVE version per policy (partial unique); immutable once ACTIVE or RETIRED | SDE-2 |
| credit_assessments, assessment_reasons | application_id, profile_id, policy_version_id, model_version_id, score, pd, risk_grade, recommendation, recommended_amount_minor, recommended_tenure_months, flags | Immutable (update trigger); reasons ordered by weight | SDE-2 |
| underwriting_cases, underwriting_decisions (built: migration `20261226000003`; conditions are a column of the decision, no priority yet) | case: application_id, status, recommendation, score_id, assignee_id, maker_id, checker_id, outcome; decision: kind, decided_by, maker_id, reason_codes, conditions, justification, is_override | Unique case per application; `CHECK (checker_id <> maker_id)` on the case and `CHECK (decided_by <> maker_id)` on checker decisions; decisions append-only; forced RLS | SDE-2 |
| sanction_offers (added CX-A.03) | organization_id, application_id, amount_minor, annual_rate, tenure_months, emi_minor, schedule JSONB, valid_until | One current offer per application (FR-UW-06) | SDE-2 |
| loans, repayment_schedules, repayment_events | loan_id, status, instalment_no, due_date, principal_minor, interest_minor, external_event_id, paid_amount_minor, paid_on | Unique (organization_id, loan_id, external_event_id); repayment_events append-only | SDE-2 |
| integration_keys (added CX-A.03) | organization_id, id, key_id, secret_enc, status, rotated_at | Per-tenant HMAC key for LMS events (FR-PF-01) | SDE-2 |
| notifications | organization_id, id, recipient_user_id, type, payload, read_at | Index (organization_id, recipient_user_id, read_at, created_at) | SDE-2 |
| report_jobs | organization_id, id, type, filters, status, file_ref, expires_at | Metadata only; files in GridFS | SDE-2 |
| risk_signals | loan_id, signal_type, severity, value, detected_on, acknowledged_by | Index (organization_id, severity, detected_on); unique (organization_id, loan_id, signal_type, detected_on) | SDE-3 |
| model_versions, inference_records, model_metrics | name, version, artifact_sha256, training_data_sha256, git_commit, feature_list, metrics JSONB, status, approved_by; inference: model_version_id, feature_vector_sha256, output, top_reasons, latency_ms | model_versions unique (name, version); inference_records append-only | SDE-3 |
| processed_events (added CX-A.04) | consumer_group, event_id, organization_id, topic, partition, kafka_offset, processed_at | PK (consumer_group, event_id); specified in [10 Event architecture](10-event-architecture.md) | SDE-3 |
| outbox_events | id, organization_id, aggregate_type, aggregate_id, event_type, schema_version, topic, payload, correlation_id, causation_id, traceparent, created_at, published_at, publish_attempts, last_error (as in [10 Event architecture](10-event-architecture.md), PA-F-15) | Index `idx_outbox_events_unpublished (created_at, id) WHERE published_at IS NULL` | SDE-3 |
| dpd_snapshots (PA-F-12) | organization_id, loan_id, as_of, dpd_days, bucket, outstanding_minor | Unique (organization_id, loan_id, as_of); written by `portfolio.dpd` | SDE-3 |
| batch_runs (PA-F-12) | organization_id, id, kind, status, total, done, failed, started_at, finished_at | Progress of batch jobs (re-scoring, imports); one row per run | SDE-2 |
| segment_assignments (PA-F-12) | organization_id, borrower_id, segment, model_version_id, assigned_at | Unique (organization_id, borrower_id, model_version_id) | SDE-3 |
| review_tasks (PA-F-12) | organization_id, id, kind, subject_type, subject_id, assignee_id, status, due_at | Index (organization_id, status, due_at); override and drift reviews (FR-ML-03) | SDE-3 |
| platform_admins (added CX-A.05) | id, email, full_name, password_hash, mfa required, status, permissions (platform catalogue) | Separate from tenant users; no memberships (FR-ORG-04) | Staff |
| break_glass_grants (added CX-A.03) | id, platform_user_id, approved_by, organization_id, reason, access_mode (READ_ONLY default), starts_at, ends_at | `CHECK (approved_by <> platform_user_id)`; `CHECK (ends_at <= starts_at + interval '4 hours')`; every use audited in the tenant chain (FR-ORG-04, FR-ORG-06) | Staff |

## Entity relationship diagrams

### Identity and tenancy

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ MEMBERSHIPS : holds
    ROLES ||--o{ MEMBERSHIPS : grants
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    ORGANIZATIONS ||--o{ ROLES : "defines custom (SDE-2)"
    ORGANIZATIONS ||--o{ INVITATIONS : issues
    MEMBERSHIPS ||--o{ REFRESH_TOKENS : "sessions of"
    ORGANIZATIONS ||--|| AUDIT_CHAIN_HEADS : "chain head"
    ORGANIZATIONS ||--o{ AUDIT_EVENTS : logs
    ORGANIZATIONS {
        uuid id PK
        text slug
        char currency
        text time_zone
        text status
    }
    MEMBERSHIPS {
        uuid organization_id
        uuid id PK
        uuid user_id FK
        uuid role_id FK
        int role_version
    }
    REFRESH_TOKENS {
        uuid organization_id
        uuid id PK
        uuid family_id
        bytea token_hash
    }
```

The diagram shows how users reach a tenant only through memberships, how roles and permissions attach, and the per-tenant audit chain.

### Lending core

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ BORROWERS : owns
    ORGANIZATIONS ||--o{ LOAN_PRODUCTS : offers
    BORROWERS ||--o{ LOAN_APPLICATIONS : applies
    LOAN_PRODUCTS ||--o{ LOAN_APPLICATIONS : for
    LOAN_APPLICATIONS ||--o{ APPLICATION_STATE_HISTORY : records
    BORROWERS ||--o{ DOCUMENTS : uploads
    LOAN_APPLICATIONS ||--o{ DOCUMENTS : "optionally linked"
    LOAN_PRODUCTS ||--o{ POLICY_VERSIONS : "governed by (SDE-2)"
    LOAN_APPLICATIONS ||--o{ CREDIT_ASSESSMENTS : "assessed by (SDE-2)"
    LOAN_APPLICATIONS ||--o| UNDERWRITING_CASES : "reviewed in (SDE-2)"
    UNDERWRITING_CASES ||--o{ UNDERWRITING_DECISIONS : "decided by"
    BORROWERS {
        uuid organization_id
        uuid id PK
        bytea pan_enc
        bytea pan_bidx
    }
    LOAN_APPLICATIONS {
        uuid organization_id
        uuid id PK
        uuid borrower_id FK
        uuid product_id FK
        bigint amount_minor
        text status
        int version
    }
```

The diagram shows the SDE-1 lending tables (borrowers, products, applications, history, documents) and where SDE-2 policy, assessment and underwriting tables attach. Every edge is a composite (organization_id, id) foreign key.

### Financial data

```mermaid
erDiagram
    BORROWERS ||--o{ CONSENTS : grants
    CONSENTS ||--o{ CONSENT_EVENTS : "changes recorded in"
    DOCUMENTS ||--o| STATEMENT_PERIODS : yields
    BANK_ACCOUNTS ||--o{ STATEMENT_PERIODS : "statements of"
    STATEMENT_PERIODS ||--o{ TRANSACTIONS : contains
    BORROWERS ||--o{ FINANCIAL_PROFILES : "summarised by"
    FINANCIAL_PROFILES ||--o{ CREDIT_ASSESSMENTS : "input to"
    TRANSACTIONS {
        uuid organization_id
        uuid id PK
        uuid statement_period_id FK
        int line_no
        bigint amount_minor
        text category
    }
    FINANCIAL_PROFILES {
        uuid organization_id
        uuid id PK
        int version
        numeric dti
        bool reconciled
        text analysis_sha256
    }
```

The diagram shows the SDE-2 path from consent and documents to statement periods, transactions and immutable profile versions.

### Portfolio and models

```mermaid
erDiagram
    LOAN_APPLICATIONS ||--o| LOANS : becomes
    LOANS ||--o{ REPAYMENT_SCHEDULES : scheduled
    LOANS ||--o{ REPAYMENT_EVENTS : "repaid by"
    LOANS ||--o{ RISK_SIGNALS : "flagged by"
    MODEL_VERSIONS ||--o{ INFERENCE_RECORDS : produces
    MODEL_VERSIONS ||--o{ MODEL_METRICS : measured
    MODEL_VERSIONS ||--o{ CREDIT_ASSESSMENTS : "scored by"
    REPAYMENT_EVENTS {
        uuid organization_id
        uuid id PK
        uuid loan_id FK
        text external_event_id
        bigint paid_amount_minor
        date paid_on
    }
    MODEL_VERSIONS {
        uuid id PK
        text name
        text version
        text artifact_sha256
        text status
    }
```

The diagram shows booked loans with their schedules, repayments and signals (SDE-2 and SDE-3), and the model registry feeding inference records and assessments (SDE-3).

## MongoDB collections

**Tenant scoping in Mongo:**
- Every Mongo access goes through a repository in the owning module that injects `organizationId` from the request context into every filter and every inserted document.
- The repository refuses to run if the context has no tenant. This is the Mongo equivalent of RLS (blueprint section 7).
- A unit test fails if any repository method builds a filter without `organizationId`.

| Collection | Owner | Contents | Indexes and validation | Level |
|---|---|---|---|---|
| GridFS bucket `documents` (`documents.files`, `documents.chunks`) | documents | File bytes; `metadata: { organizationId, documentId, contentType, sha256, pageCount, hasTextLayer }` | Index `metadata.organizationId` + `metadata.documentId` | SDE-1 |
| `document_extractions` | documents | Pages, raw rows, parser diagnostics | `$jsonSchema` validator; unique (organizationId, documentId, parserVersion) | SDE-2 |
| `financial_analyses` | financial-analysis | Monthly series, category breakdowns, recurring obligations | `$jsonSchema`; unique (organizationId, borrowerId, profileVersion) | SDE-2 |

`$jsonSchema` outline for `document_extractions` (fixed at SDE-2):

```json
{
  "bsonType": "object",
  "required": ["organizationId", "documentId", "parser", "parserVersion", "pages", "rows", "diagnostics", "createdAt"],
  "properties": {
    "organizationId": { "bsonType": "string" },
    "documentId": { "bsonType": "string" },
    "parser": { "enum": ["template", "generic", "csv"] },
    "parserVersion": { "bsonType": "string" },
    "pages": { "bsonType": "array", "items": { "bsonType": "object", "required": ["no", "text"] } },
    "rows": { "bsonType": "array" },
    "diagnostics": { "bsonType": "object" },
    "createdAt": { "bsonType": "date" }
  }
}
```

`$jsonSchema` outline for `financial_analyses` (fixed at SDE-2):

```json
{
  "bsonType": "object",
  "required": ["organizationId", "borrowerId", "profileVersion", "analysisVersion", "monthly", "categories", "createdAt"],
  "properties": {
    "organizationId": { "bsonType": "string" },
    "borrowerId": { "bsonType": "string" },
    "profileVersion": { "bsonType": "int" },
    "analysisVersion": { "bsonType": "string" },
    "monthly": { "bsonType": "array", "description": "per month: incomeMinor, expenseMinor, netMinor as strings" },
    "categories": { "bsonType": "object" },
    "recurringObligations": { "bsonType": "array" },
    "createdAt": { "bsonType": "date" }
  }
}
```

Money inside Mongo payloads is stored as decimal strings of minor units, never as doubles (NFR-FIN-01).

## Redis keyspace

| Pattern | Purpose | TTL | Level |
|---|---|---|---|
| `rl:{route-group}:{ip or userId}` | Rate-limit counters | Window length | SDE-1 |
| `perm:{orgId}:{userId}:{roleVersion}` | Removed (task 8): the access check reads membership and permissions in one round trip (`credx_live_session`) | - | SDE-1 |
| `cache:policy:{policyVersionId}` | Parsed published policy (immutable, so safe to cache) | 1 hour | SDE-2 |
| `lock:idem:{orgId}:{key}` | In-flight idempotency lock; the stored result lives in Postgres | 30 seconds | SDE-2 |
| `bull:{queue}:*` | BullMQ queues | Managed by BullMQ | SDE-2 |

**Rules:**
- **Eviction:** Redis runs with `maxmemory-policy noeviction`, because BullMQ requires it. Every cache key therefore has an explicit TTL, and nothing relies on eviction.
- **Loss of Redis:** losing Redis loses queued-but-unstarted jobs and caches. Jobs are recoverable because their source state is in Postgres (a QUEUED document with no job is re-enqueued by the stuck-job sweep).

## Cross-store consistency

There is no transaction across stores (ADR-004), so CredX uses a fixed write order and verification.

1. **Payload first, then the Postgres row with its hash.** Upload streams to GridFS while computing SHA-256, then inserts the documents row (with storage_ref and sha256) and the audit event in one transaction. The same order applies to extraction payloads and analysis payloads, with `extraction_ref`, `analysis_ref` and `analysis_sha256`.
2. **Hash verification on read.** Reading a payload through a Postgres reference recomputes or compares its hash. A mismatch is an integrity error: it is logged, alerted, and shown as such in the dossier, and never silently used.
3. **Orphan sweeper.** A nightly job (worker, SDE-2; a manual script at SDE-1) deletes GridFS files and Mongo payloads older than 24 hours that no Postgres row references.

| Failure point | Result | Recovery |
|---|---|---|
| GridFS write fails | No Postgres row; 500 INTERNAL_ERROR | Client retries the upload |
| GridFS write succeeds, Postgres transaction fails | Orphan file | Sweeper deletes it after 24 hours |
| Postgres row exists, payload missing or hash mismatch | Integrity error on read | Alert; reprocess the document (SDE-2) |
| Redis lost | Queued jobs and caches lost | Stuck-job sweep re-enqueues from Postgres state |

## Row Level Security (built: migration `20261226000002_row_level_security.js`)

RLS is a second line of defence behind repository scoping (ADR-002, FR-ORG-01).

1. **Roles:**
   - `credx_migrator` owns the tables and runs migrations. RLS is FORCED, so the owner is subject to it too: it sees rows only through the `platform_access` policy, which requires `app.scope = 'platform'`.
   - `credx_app` is used by the API and worker, owns nothing, and has `NOBYPASSRLS`.
2. **Policies:** every tenant table (every table with `organization_id`, and `organizations` by `id`) has `ENABLE` and `FORCE ROW LEVEL SECURITY` and the policy `tenant_isolation`: `organization_id = app_current_org()` for reads and writes. `app_current_org()` reads `current_setting('app.org_id', true)`. Exceptions: system roles (`organization_id IS NULL`) are readable by everyone; platform audit-chain rows (`organization_id IS NULL`) are visible only when no tenant is set. `role_permissions` has no tenant column: a row is visible when its role is (system roles and the tenant's own).
3. **Setting the tenant:** `inTenantTx` and `inOrgTx` open every tenant transaction with `set_config('app.org_id', $1, true)`, which ends with the transaction.
4. **Pooled-connection risk:** the setting is transaction-local and tenant queries run inside a transaction. **Test:** one pooled connection used by tenant A, then B, then with no tenant, leaks nothing (`tests/security/rls.test.js`).
5. **No tenant set:** `app_current_org()` is NULL, so the policy matches no rows. A missing tenant fails closed.
6. **Platform-wide work** goes through reviewed `SECURITY DEFINER` functions owned by the migration role, each the one query its caller needs; each opens `app.scope` for its own statements and clears it before returning: `credx_login_memberships` (login), `credx_refresh_token_tenant` and `credx_invitation_tenant` (a token hash names the tenant; the rest runs inside it), `credx_revoke_user_sessions` (logout-all, PA-F-34), `credx_revoke_other_sessions` (password change), `credx_outbox_stats`, `credx_outbox_dead_letters_waiting` and `credx_recent_score_bins` (metrics and drift), `credx_orgs_with_other_key` (key rotation) and `credx_organization_ids` (audit verification). The worker role `credx_worker` (finish run, task 7) executes only `credx_outbox_claim` (outbox relay), `credx_requeue_unprocessed_events` (recovery after Redis lost data), `credx_purge_published_outbox` and `credx_purge_expired_idempotency` (retention), and holds only the table privileges its jobs need. A test fails if either role can execute a definer function outside its list (`tests/security/database-roles.test.js`).
7. **Gate evidence:** an unfiltered query as the application role reads, updates and deletes only the current tenant's rows, cannot insert into another tenant, and sees nothing without a tenant; a test fails if a tenant table has no forced policy (`tests/security/rls.test.js`).

## Migration strategy

- **Tool:** knex migrations in `apps/api/migrations`, run by the migrator role as a Kubernetes Job before the Deployment rollout.
- **Forward-only in production.** Each migration also has a `down` used only in development.
- **Commands** (`node scripts/migrate.js`, finish run task 5): `latest` (the default) applies every pending migration as one batch; `rollback` undoes the latest batch only; `rollback-all` undoes every migration and refuses to run without `--yes`, and always when `NODE_ENV=production`. Any other command or option is refused (exit 2).
- **Upgrade test:** `tests/integration/migrations.test.js` builds a scratch database at main's three migrations, writes rows in main's schema, upgrades it to the newest schema and checks the rows, row-level security and the app on them.
- **Expand and contract.** For example, to rename a column: add the new column, dual-write, backfill, switch reads, then drop the old column in a later release. The old and new application versions must both work against the expanded schema.
- **CI checks:** migrations run up from an empty database (the test database), and up from main's schema with rows (the upgrade test). Constraint tests assert every CHECK, unique and foreign key named in this document.
- **Reference data in migrations:** system roles and their permissions, and the platform audit chain head.
- **Seed data (development only):** obviously fake data (organization "Demo Lender", PAN ABCDE1234F, phone +91 90000 00000). It is loaded by a separate seed command that refuses to run when `NODE_ENV=production`.
- **Large-table changes** (SDE-3 and later): indexes are created `CONCURRENTLY` in their own migration; backfills run in batches.

## Hot queries

These are the expected high-frequency queries and the index each relies on. Measured latency is an SDE-3 deliverable (NFR-PERF-01); nothing here is a measured result.

| Query | Index | Level |
|---|---|---|
| Application list by status, newest first, cursor-paginated | `idx_loan_applications_organization_id_status_created_at_id` | SDE-1 |
| Dashboard counts per application state | same index (index-only count per status) | SDE-1 |
| Borrower search by exact PAN (blind index) | `uq_borrowers_organization_id_pan_bidx` | SDE-1 |
| Borrower search by name prefix | `idx_borrowers_organization_id_full_name_normalized` | SDE-1 |
| Refresh-token lookup and family revocation | `uq_refresh_tokens_token_hash`, `idx_refresh_tokens_family_id` | SDE-1 |
| Permission load on cache miss | `uq_memberships_organization_id_user_id`, `role_permissions_pkey` | SDE-1 |
| Underwriting case queue by product and priority | Planned: `(organization_id, status, product_id, priority, created_at)` on underwriting_cases | SDE-2 |
| Transactions of a borrower over a date range | `(organization_id, borrower_id, txn_date)` on transactions | SDE-2 |
| Unpublished outbox rows | `(created_at, id) WHERE published_at IS NULL` on outbox_events | SDE-3 |

## Related ADRs

- [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md): Shared-schema multi-tenancy
- [ADR-0003](../adr/0003-money-as-integer-minor-units.md): Money as integer minor units
- [ADR-0004](../adr/0004-postgres-system-of-record-mongo-payloads.md): PostgreSQL system of record, MongoDB payloads
- [ADR-0005](../adr/0005-gridfs-document-storage.md): GridFS document storage
- [ADR-0012](../adr/0012-knex-query-builder-no-orm.md): knex query builder, no ORM
