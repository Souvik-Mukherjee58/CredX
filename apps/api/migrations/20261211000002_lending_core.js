// SDE-1 lending tables: borrowers, loan products, applications, state history, documents (07). Expand-only.
import { grantApp } from './20261211000001_identity_and_audit.js';

const STATES = `('DRAFT','SUBMITTED','IN_ASSESSMENT','ASSESSED','IN_UNDERWRITING','PENDING_APPROVAL','APPROVED',
  'CONDITIONALLY_APPROVED','REJECTED','WITHDRAWN','EXPIRED','BOOKED')`;

/** @param {string} t */
const updatedAt = (t) => `CREATE TRIGGER trg_${t}_set_updated_at BEFORE UPDATE ON ${t}
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();`;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE TABLE borrowers (
    organization_id UUID NOT NULL CONSTRAINT fk_borrowers_organizations REFERENCES organizations (id),
    id UUID NOT NULL CONSTRAINT borrowers_pkey PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'INDIVIDUAL',
    full_name TEXT NOT NULL,
    full_name_normalized TEXT NOT NULL,
    date_of_birth DATE NOT NULL,
    pan_enc BYTEA NOT NULL,
    pan_bidx BYTEA NOT NULL,
    pan_last4 CHAR(4) NOT NULL,
    phone_enc BYTEA,
    phone_bidx BYTEA,
    phone_last4 CHAR(4),
    enc_key_id TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    declared_monthly_income_minor BIGINT,
    currency CHAR(3) NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    deleted_at TIMESTAMPTZ,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_borrowers_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_borrowers_created_by FOREIGN KEY (organization_id, created_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_borrowers_type CHECK (type IN ('INDIVIDUAL','SOLE_PROPRIETOR')),
    CONSTRAINT ck_borrowers_employment_type CHECK (employment_type IN ('SALARIED','SELF_EMPLOYED','UNEMPLOYED','RETIRED','OTHER')),
    CONSTRAINT ck_borrowers_status CHECK (status IN ('ACTIVE','DELETED')),
    CONSTRAINT ck_borrowers_status_deleted CHECK ((status = 'DELETED') = (deleted_at IS NOT NULL)),
    CONSTRAINT ck_borrowers_pan_bidx_length CHECK (octet_length(pan_bidx) = 32),
    CONSTRAINT ck_borrowers_pan_last4 CHECK (pan_last4 ~ '^[0-9]{3}[A-Z]$'),
    CONSTRAINT ck_borrowers_phone_last4 CHECK (phone_last4 ~ '^[0-9]{4}$'),
    CONSTRAINT ck_borrowers_income CHECK (declared_monthly_income_minor >= 0),
    CONSTRAINT ck_borrowers_currency CHECK (currency ~ '^[A-Z]{3}$')
  );
  ${updatedAt('borrowers')}
  CREATE UNIQUE INDEX uq_borrowers_organization_id_pan_bidx ON borrowers (organization_id, pan_bidx) WHERE deleted_at IS NULL;
  CREATE INDEX idx_borrowers_organization_id_full_name_normalized ON borrowers
    (organization_id, full_name_normalized text_pattern_ops) WHERE deleted_at IS NULL;
  CREATE INDEX idx_borrowers_organization_id_phone_bidx ON borrowers (organization_id, phone_bidx) WHERE deleted_at IS NULL;
  CREATE INDEX idx_borrowers_organization_id_created_at_id ON borrowers (organization_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;

  CREATE TABLE loan_products (
    organization_id UUID NOT NULL CONSTRAINT fk_loan_products_organizations REFERENCES organizations (id),
    id UUID NOT NULL CONSTRAINT loan_products_pkey PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    currency CHAR(3) NOT NULL,
    min_amount_minor BIGINT NOT NULL,
    max_amount_minor BIGINT NOT NULL,
    min_tenure_months INT NOT NULL,
    max_tenure_months INT NOT NULL,
    min_annual_rate NUMERIC(9,6) NOT NULL,
    max_annual_rate NUMERIC(9,6) NOT NULL,
    processing_fee_rate NUMERIC(9,6) NOT NULL DEFAULT 0,
    processing_fee_flat_minor BIGINT NOT NULL DEFAULT 0,
    eligible_borrower_types TEXT[] NOT NULL DEFAULT '{INDIVIDUAL}',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_loan_products_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT uq_loan_products_organization_id_code UNIQUE (organization_id, code),
    CONSTRAINT fk_loan_products_created_by FOREIGN KEY (organization_id, created_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_loan_products_amounts CHECK (min_amount_minor > 0 AND min_amount_minor <= max_amount_minor),
    CONSTRAINT ck_loan_products_tenure CHECK (min_tenure_months >= 1 AND min_tenure_months <= max_tenure_months),
    CONSTRAINT ck_loan_products_rates CHECK (min_annual_rate >= 0 AND min_annual_rate <= max_annual_rate),
    CONSTRAINT ck_loan_products_fees CHECK (processing_fee_rate >= 0 AND processing_fee_flat_minor >= 0),
    CONSTRAINT ck_loan_products_borrower_types CHECK (cardinality(eligible_borrower_types) >= 1
      AND eligible_borrower_types <@ ARRAY['INDIVIDUAL','SOLE_PROPRIETOR']),
    CONSTRAINT ck_loan_products_code_format CHECK (code ~ '^[A-Z0-9_-]{2,32}$'),
    CONSTRAINT ck_loan_products_status CHECK (status IN ('ACTIVE','INACTIVE')),
    CONSTRAINT ck_loan_products_currency CHECK (currency ~ '^[A-Z]{3}$')
  );
  ${updatedAt('loan_products')}
  CREATE INDEX idx_loan_products_organization_id_status_created_at ON loan_products (organization_id, status, created_at, id);

  CREATE TABLE loan_applications (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT loan_applications_pkey PRIMARY KEY,
    reference_no TEXT NOT NULL,
    borrower_id UUID NOT NULL,
    product_id UUID NOT NULL,
    amount_minor BIGINT NOT NULL,
    currency CHAR(3) NOT NULL,
    tenure_months INT NOT NULL,
    purpose TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT',
    version INT NOT NULL DEFAULT 1,
    policy_version_id UUID,
    submitted_at TIMESTAMPTZ,
    decided_at TIMESTAMPTZ,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_loan_applications_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT uq_loan_applications_organization_id_reference_no UNIQUE (organization_id, reference_no),
    CONSTRAINT fk_loan_applications_borrowers FOREIGN KEY (organization_id, borrower_id) REFERENCES borrowers (organization_id, id),
    CONSTRAINT fk_loan_applications_loan_products FOREIGN KEY (organization_id, product_id) REFERENCES loan_products (organization_id, id),
    CONSTRAINT fk_loan_applications_created_by FOREIGN KEY (organization_id, created_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_loan_applications_amount CHECK (amount_minor > 0),
    CONSTRAINT ck_loan_applications_tenure CHECK (tenure_months > 0),
    CONSTRAINT ck_loan_applications_status CHECK (status IN ${STATES}),
    CONSTRAINT ck_loan_applications_purpose_length CHECK (char_length(purpose) <= 500),
    CONSTRAINT ck_loan_applications_submitted_at CHECK (status IN ('DRAFT','WITHDRAWN') OR submitted_at IS NOT NULL),
    CONSTRAINT ck_loan_applications_currency CHECK (currency ~ '^[A-Z]{3}$')
  );
  ${updatedAt('loan_applications')}
  CREATE INDEX idx_loan_applications_organization_id_status_created_at_id ON loan_applications (organization_id, status, created_at DESC, id DESC);
  CREATE INDEX idx_loan_applications_organization_id_created_at_id ON loan_applications (organization_id, created_at DESC, id DESC);
  CREATE INDEX idx_loan_applications_organization_id_borrower_id ON loan_applications (organization_id, borrower_id);

  CREATE TABLE application_state_history (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT application_state_history_pkey PRIMARY KEY,
    application_id UUID NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT,
    actor_type TEXT NOT NULL,
    actor_id UUID,
    request_id UUID,
    application_version INT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    CONSTRAINT uq_application_state_history_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_application_state_history_loan_applications FOREIGN KEY (organization_id, application_id)
      REFERENCES loan_applications (organization_id, id),
    CONSTRAINT fk_application_state_history_actor FOREIGN KEY (organization_id, actor_id) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_application_state_history_statuses CHECK ((from_status IS NULL OR from_status IN ${STATES}) AND to_status IN ${STATES}),
    CONSTRAINT ck_application_state_history_create CHECK ((from_status IS NULL) = (action = 'create')),
    CONSTRAINT ck_application_state_history_actor CHECK (actor_type <> 'USER' OR actor_id IS NOT NULL),
    CONSTRAINT ck_application_state_history_actor_type CHECK (actor_type IN ('USER','SYSTEM','INTEGRATION'))
  );
  CREATE INDEX idx_application_state_history_organization_id_application_id_at ON application_state_history
    (organization_id, application_id, at, id);
  CREATE TRIGGER trg_application_state_history_append_only BEFORE UPDATE OR DELETE ON application_state_history
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();

  CREATE TABLE documents (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT documents_pkey PRIMARY KEY,
    borrower_id UUID NOT NULL,
    application_id UUID,
    type TEXT NOT NULL DEFAULT 'UNCLASSIFIED',
    status TEXT NOT NULL DEFAULT 'UPLOADED',
    content_type TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    size_bytes BIGINT NOT NULL,
    page_count INT,
    has_text_layer BOOLEAN,
    storage_ref TEXT NOT NULL,
    extraction_ref TEXT,
    consent_id UUID,
    processing_attempt INT NOT NULL DEFAULT 0,
    failure_reason TEXT,
    uploaded_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_documents_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT uq_documents_organization_id_borrower_id_sha256 UNIQUE (organization_id, borrower_id, sha256),
    CONSTRAINT fk_documents_borrowers FOREIGN KEY (organization_id, borrower_id) REFERENCES borrowers (organization_id, id),
    CONSTRAINT fk_documents_loan_applications FOREIGN KEY (organization_id, application_id) REFERENCES loan_applications (organization_id, id),
    CONSTRAINT fk_documents_uploaded_by FOREIGN KEY (organization_id, uploaded_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_documents_status CHECK (status IN ('UPLOADED','QUEUED','PROCESSING','PROCESSED','FAILED','REJECTED')),
    CONSTRAINT ck_documents_type CHECK (type IN ('BANK_STATEMENT','SALARY_SLIP','ITR','OTHER','UNCLASSIFIED')),
    CONSTRAINT ck_documents_content_type CHECK (content_type IN ('application/pdf','text/csv')),
    CONSTRAINT ck_documents_size CHECK (size_bytes > 0 AND size_bytes <= 20971520),
    CONSTRAINT ck_documents_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_documents_failure_reason CHECK (failure_reason IS NULL OR (status IN ('FAILED','REJECTED') AND failure_reason IN
      ('NO_TEXT_LAYER','ENCRYPTED_PDF','PAGE_LIMIT_EXCEEDED','UNSUPPORTED_LAYOUT','CONSENT_REVOKED','PROCESSING_ERROR'))),
    CONSTRAINT ck_documents_filename_length CHECK (char_length(original_filename) BETWEEN 1 AND 255)
  );
  ${updatedAt('documents')}
  CREATE INDEX idx_documents_organization_id_borrower_id_created_at ON documents (organization_id, borrower_id, created_at DESC, id DESC);
  CREATE INDEX idx_documents_organization_id_application_id ON documents (organization_id, application_id) WHERE application_id IS NOT NULL;
  CREATE INDEX idx_documents_status_updated_at ON documents (status, updated_at) WHERE status IN ('QUEUED','PROCESSING','FAILED');
  `);
  await grantApp(knex);
  const role = process.env.APP_DB_ROLE ?? 'credx_app';
  const { rows } = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [role]);
  if (rows.length > 0)
    await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON application_state_history FROM ${role}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(
    'DROP TABLE IF EXISTS documents, application_state_history, loan_applications, loan_products, borrowers CASCADE',
  );
}
