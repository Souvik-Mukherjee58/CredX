// Quality run Phase 2 and 3 tables (07 Database architecture rows; expand-only): idempotency keys (NFR-FIN-03),
// the transactional outbox with leases and its dead letters (10 Event architecture), processed events for
// consumer deduplication, and scorecard results with their reason codes (FR-ML-02, ADR-0019).
/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE TABLE idempotency_keys (
    organization_id UUID NOT NULL CONSTRAINT fk_idempotency_keys_organizations REFERENCES organizations (id),
    key TEXT NOT NULL,
    request_hash BYTEA NOT NULL,
    response_status INT NOT NULL,
    response_body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT idempotency_keys_pkey PRIMARY KEY (organization_id, key),
    CONSTRAINT ck_idempotency_keys_key CHECK (key ~ '^[A-Za-z0-9_-]{8,128}$'),
    CONSTRAINT ck_idempotency_keys_hash CHECK (octet_length(request_hash) = 32),
    CONSTRAINT ck_idempotency_keys_status CHECK (response_status BETWEEN 200 AND 299),
    CONSTRAINT ck_idempotency_keys_expiry CHECK (expires_at > created_at)
  );
  CREATE INDEX idx_idempotency_keys_expires_at ON idempotency_keys (expires_at);

  CREATE TABLE outbox_events (
    id UUID NOT NULL CONSTRAINT outbox_events_pkey PRIMARY KEY,
    organization_id UUID NOT NULL CONSTRAINT fk_outbox_events_organizations REFERENCES organizations (id),
    aggregate_type TEXT NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type TEXT NOT NULL,
    schema_version INT NOT NULL DEFAULT 1,
    topic TEXT NOT NULL,
    payload JSONB NOT NULL,
    correlation_id UUID,
    causation_id UUID,
    traceparent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    published_at TIMESTAMPTZ,
    publish_attempts INT NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_owner TEXT,
    lease_until TIMESTAMPTZ,
    CONSTRAINT ck_outbox_events_attempts CHECK (publish_attempts >= 0),
    CONSTRAINT ck_outbox_events_lease_pair CHECK ((lease_owner IS NULL) = (lease_until IS NULL))
  );
  CREATE INDEX idx_outbox_events_unpublished ON outbox_events (created_at, id) WHERE published_at IS NULL;

  CREATE TABLE outbox_dead_letters (
    id UUID NOT NULL CONSTRAINT outbox_dead_letters_pkey PRIMARY KEY,
    organization_id UUID NOT NULL CONSTRAINT fk_outbox_dead_letters_organizations REFERENCES organizations (id),
    aggregate_type TEXT NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type TEXT NOT NULL,
    schema_version INT NOT NULL,
    topic TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    publish_attempts INT NOT NULL,
    last_error TEXT,
    dead_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    replayed_at TIMESTAMPTZ
  );
  CREATE INDEX idx_outbox_dead_letters_organization_id_dead_at ON outbox_dead_letters (organization_id, dead_at);

  CREATE TABLE processed_events (
    consumer_group TEXT NOT NULL,
    event_id UUID NOT NULL,
    organization_id UUID NOT NULL,
    topic TEXT NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT processed_events_pkey PRIMARY KEY (consumer_group, event_id)
  );

  CREATE TABLE credit_scores (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT credit_scores_pkey PRIMARY KEY,
    application_id UUID NOT NULL,
    model_name TEXT,
    model_version TEXT,
    feature_version TEXT,
    pd NUMERIC(12,10),
    score NUMERIC(10,4),
    recommendation TEXT NOT NULL,
    flags TEXT[] NOT NULL DEFAULT '{}',
    reasons JSONB NOT NULL DEFAULT '[]',
    bins INT[] NOT NULL DEFAULT '{}',
    shadow JSONB,
    latency_ms INT NOT NULL,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    CONSTRAINT uq_credit_scores_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_credit_scores_loan_applications FOREIGN KEY (organization_id, application_id) REFERENCES loan_applications (organization_id, id),
    CONSTRAINT fk_credit_scores_created_by FOREIGN KEY (organization_id, created_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_credit_scores_recommendation CHECK (recommendation IN ('APPROVE','DECLINE','REFER')),
    CONSTRAINT ck_credit_scores_pd CHECK (pd IS NULL OR (pd >= 0 AND pd <= 1)),
    CONSTRAINT ck_credit_scores_model CHECK ((pd IS NULL) = (model_version IS NULL))
  );
  CREATE INDEX idx_credit_scores_organization_id_application_id_created_at ON credit_scores (organization_id, application_id, created_at DESC, id DESC);
  CREATE INDEX idx_credit_scores_organization_id_model_version_created_at ON credit_scores (organization_id, model_version, created_at DESC);
  `);
  // Grants on the new tables only: grantApp() would re-grant UPDATE and DELETE on append-only tables.
  const role = process.env.APP_DB_ROLE ?? 'credx_app';
  const { rows } = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [role]);
  if (rows.length > 0) {
    await knex.raw(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON idempotency_keys, outbox_events, outbox_dead_letters, processed_events TO ${role}`,
    );
    await knex.raw(`GRANT SELECT, INSERT ON credit_scores TO ${role}`);
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(
    'DROP TABLE IF EXISTS credit_scores, processed_events, outbox_dead_letters, outbox_events, idempotency_keys CASCADE',
  );
}
