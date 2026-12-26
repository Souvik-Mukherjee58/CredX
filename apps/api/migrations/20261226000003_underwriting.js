// SDE-3 hardening, task 4 (expand-only): underwriting cases and decisions (07 "later tables"; FR-UW-01 to FR-UW-05).
// - underwriting_cases: exactly one case per application (unique), created at submission or at assessment, whichever
//   comes first. The maker (who referred to a checker) and the checker are different people: CHECK constraint.
// - underwriting_decisions: append-only record of every human action on a case. A checker decision names the maker it
//   checks and must be by someone else: CHECK constraint. Overrides carry a justification; conditional approvals carry
//   at least one condition.
// Both tables get forced row-level security like every tenant table (migration 20261226000002).

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const POLICY = 'organization_id = app_current_org()';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  const { rows } = await knex.raw('SELECT current_user AS owner');
  const owner = rows[0].owner;
  await knex.raw(`
  CREATE TABLE underwriting_cases (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT underwriting_cases_pkey PRIMARY KEY,
    application_id UUID NOT NULL,
    product_id UUID NOT NULL,
    status TEXT NOT NULL DEFAULT 'NEW',
    recommendation TEXT,
    score_id UUID,
    assignee_id UUID,
    maker_id UUID,
    checker_id UUID,
    outcome TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_underwriting_cases_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT uq_underwriting_cases_organization_id_application_id UNIQUE (organization_id, application_id),
    CONSTRAINT fk_underwriting_cases_loan_applications FOREIGN KEY (organization_id, application_id)
      REFERENCES loan_applications (organization_id, id),
    CONSTRAINT fk_underwriting_cases_loan_products FOREIGN KEY (organization_id, product_id)
      REFERENCES loan_products (organization_id, id),
    CONSTRAINT fk_underwriting_cases_credit_scores FOREIGN KEY (organization_id, score_id)
      REFERENCES credit_scores (organization_id, id),
    CONSTRAINT fk_underwriting_cases_assignee FOREIGN KEY (organization_id, assignee_id)
      REFERENCES memberships (organization_id, user_id),
    CONSTRAINT fk_underwriting_cases_maker FOREIGN KEY (organization_id, maker_id)
      REFERENCES memberships (organization_id, user_id),
    CONSTRAINT fk_underwriting_cases_checker FOREIGN KEY (organization_id, checker_id)
      REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_underwriting_cases_status CHECK (status IN ('NEW','QUEUED','CLAIMED','PENDING_APPROVAL','DECIDED','CLOSED')),
    CONSTRAINT ck_underwriting_cases_recommendation CHECK (recommendation IS NULL OR recommendation IN ('APPROVE','DECLINE','REFER')),
    CONSTRAINT ck_underwriting_cases_outcome CHECK (outcome IS NULL OR outcome IN ('APPROVED','CONDITIONALLY_APPROVED','REJECTED','WITHDRAWN')),
    CONSTRAINT ck_underwriting_cases_closed_outcome CHECK ((status IN ('DECIDED','CLOSED')) = (outcome IS NOT NULL)),
    CONSTRAINT ck_underwriting_cases_claimed CHECK (status NOT IN ('CLAIMED','PENDING_APPROVAL') OR assignee_id IS NOT NULL),
    CONSTRAINT ck_underwriting_cases_pending_maker CHECK (status <> 'PENDING_APPROVAL' OR maker_id IS NOT NULL),
    CONSTRAINT ck_underwriting_cases_maker_checker CHECK (checker_id IS NULL OR maker_id IS NULL OR checker_id <> maker_id)
  );
  CREATE TRIGGER trg_underwriting_cases_set_updated_at BEFORE UPDATE ON underwriting_cases
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE INDEX idx_underwriting_cases_organization_id_status_created_at_id
    ON underwriting_cases (organization_id, status, created_at, id);

  CREATE TABLE underwriting_decisions (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT underwriting_decisions_pkey PRIMARY KEY,
    case_id UUID NOT NULL,
    application_id UUID NOT NULL,
    kind TEXT NOT NULL,
    decided_by UUID NOT NULL,
    maker_id UUID,
    reason_codes TEXT[] NOT NULL,
    conditions TEXT[] NOT NULL DEFAULT '{}',
    justification TEXT,
    is_override BOOLEAN NOT NULL DEFAULT false,
    recommendation TEXT,
    case_version INT NOT NULL,
    request_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    CONSTRAINT uq_underwriting_decisions_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_underwriting_decisions_cases FOREIGN KEY (organization_id, case_id)
      REFERENCES underwriting_cases (organization_id, id),
    CONSTRAINT fk_underwriting_decisions_loan_applications FOREIGN KEY (organization_id, application_id)
      REFERENCES loan_applications (organization_id, id),
    CONSTRAINT fk_underwriting_decisions_decided_by FOREIGN KEY (organization_id, decided_by)
      REFERENCES memberships (organization_id, user_id),
    CONSTRAINT fk_underwriting_decisions_maker FOREIGN KEY (organization_id, maker_id)
      REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_underwriting_decisions_kind CHECK (kind IN
      ('APPROVE','APPROVE_WITH_CONDITIONS','REJECT','REFER_TO_CHECKER','CHECKER_APPROVE','CHECKER_RETURN')),
    CONSTRAINT ck_underwriting_decisions_reasons CHECK (cardinality(reason_codes) BETWEEN 1 AND 10),
    CONSTRAINT ck_underwriting_decisions_conditions CHECK (kind <> 'APPROVE_WITH_CONDITIONS' OR cardinality(conditions) >= 1),
    CONSTRAINT ck_underwriting_decisions_override CHECK (NOT is_override OR justification IS NOT NULL),
    CONSTRAINT ck_underwriting_decisions_maker_checker CHECK (kind NOT IN ('CHECKER_APPROVE','CHECKER_RETURN')
      OR (maker_id IS NOT NULL AND decided_by <> maker_id))
  );
  CREATE INDEX idx_underwriting_decisions_organization_id_case_id_created_at
    ON underwriting_decisions (organization_id, case_id, created_at, id);
  CREATE TRIGGER trg_underwriting_decisions_append_only BEFORE UPDATE OR DELETE ON underwriting_decisions
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();
  ${['underwriting_cases', 'underwriting_decisions']
    .map(
      (table) => `
  ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${table} USING (${POLICY}) WITH CHECK (${POLICY});
  CREATE POLICY platform_access ON ${table} TO "${owner}"
    USING (current_setting('app.scope', true) = 'platform') WITH CHECK (current_setting('app.scope', true) = 'platform');`,
    )
    .join('\n')}
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length === 0) return;
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON underwriting_cases TO ${APP_ROLE}`);
  await knex.raw(`GRANT SELECT, INSERT ON underwriting_decisions TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS underwriting_decisions, underwriting_cases CASCADE');
}
