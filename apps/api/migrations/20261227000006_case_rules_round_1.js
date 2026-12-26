// Finish run, review round 1 (expand-only): the database rules around the copied approval limit and the checker, so
// that direct SQL as the API role cannot walk around them in several statements.
// - A case is created as NEW, never returns to NEW, and leaves NEW (other than to CLOSED) only with its application's
//   amount and currency and its product's maker approval limit copied (finding 3).
// - A checker decision needs a case in PENDING_APPROVAL whose maker is the decision's maker and who recorded the
//   referral (finding 4); above the copied limit an approval comes only out of PENDING_APPROVAL with a recorded checker
//   approval by the case's checker. The decision lookups run only when needed, so the worker role (no access to
//   underwriting_decisions) never reaches them when it opens a NEW case.
// - The worker role inserts a case with its identity columns only, so it cannot write a status, outcome or limit
//   (finding 8).
// The database still cannot tell which person sent a statement: decided_by and checker_id are what the API asserts.

const WORKER_ROLE = () => process.env.WORKER_DB_ROLE ?? 'credx_worker';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE OR REPLACE FUNCTION underwriting_case_limit() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE app_amount bigint; app_currency text; product_limit bigint;
  BEGIN
    IF TG_OP = 'INSERT' AND NEW.status <> 'NEW' THEN
      RAISE EXCEPTION 'an underwriting case starts as NEW' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status <> 'NEW' AND NEW.status = 'NEW' THEN
      RAISE EXCEPTION 'an underwriting case never returns to NEW' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status <> 'NEW' AND (
      NEW.amount_minor IS DISTINCT FROM OLD.amount_minor OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.approval_limit_minor IS DISTINCT FROM OLD.approval_limit_minor
    ) THEN
      RAISE EXCEPTION 'the amount and approval limit of a queued case are fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'NEW' AND NEW.status NOT IN ('NEW', 'CLOSED') THEN
      SELECT a.amount_minor, a.currency INTO app_amount, app_currency FROM loan_applications a
        WHERE a.organization_id = NEW.organization_id AND a.id = NEW.application_id;
      SELECT p.maker_approval_limit_minor INTO product_limit FROM loan_products p
        WHERE p.organization_id = NEW.organization_id AND p.id = NEW.product_id;
      IF NEW.amount_minor IS DISTINCT FROM app_amount OR NEW.currency IS DISTINCT FROM app_currency
        OR NEW.approval_limit_minor IS DISTINCT FROM product_limit THEN
        RAISE EXCEPTION 'a case leaves NEW only with its application amount and product limit copied'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.outcome IN ('APPROVED', 'CONDITIONALLY_APPROVED') AND NEW.approval_limit_minor IS NOT NULL
      AND NEW.amount_minor > NEW.approval_limit_minor
      AND (TG_OP = 'INSERT' OR OLD.outcome IS DISTINCT FROM NEW.outcome OR OLD.checker_id IS DISTINCT FROM NEW.checker_id) THEN
      IF TG_OP = 'INSERT' OR OLD.status <> 'PENDING_APPROVAL' OR NOT EXISTS (
        SELECT 1 FROM underwriting_decisions d
        WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.id
          AND d.kind = 'CHECKER_APPROVE' AND d.decided_by = NEW.checker_id
      ) THEN
        RAISE EXCEPTION 'an approval above the maker approval limit needs a recorded checker approval of a referral'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END $$;

  CREATE FUNCTION underwriting_checker_on_referral() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.kind IN ('CHECKER_APPROVE', 'CHECKER_RETURN') THEN
      IF NOT EXISTS (
        SELECT 1 FROM underwriting_cases c
        WHERE c.organization_id = NEW.organization_id AND c.id = NEW.case_id
          AND c.status = 'PENDING_APPROVAL' AND c.maker_id = NEW.maker_id
      ) OR NOT EXISTS (
        SELECT 1 FROM underwriting_decisions d
        WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.case_id
          AND d.kind = 'REFER_TO_CHECKER' AND d.decided_by = NEW.maker_id
      ) THEN
        RAISE EXCEPTION 'a checker decision needs a case referred by its maker' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_underwriting_decisions_checker_on_referral BEFORE INSERT ON underwriting_decisions
  FOR EACH ROW EXECUTE FUNCTION underwriting_checker_on_referral();
  `);
  const worker = WORKER_ROLE();
  const exists = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [worker]);
  if (exists.rows.length === 0) return;
  await knex.raw(`REVOKE INSERT ON underwriting_cases FROM ${worker}`);
  await knex.raw(
    `GRANT INSERT (organization_id, id, application_id, product_id) ON underwriting_cases TO ${worker}`,
  );
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  const worker = WORKER_ROLE();
  const exists = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [worker]);
  if (exists.rows.length > 0) {
    await knex.raw(
      `REVOKE INSERT (organization_id, id, application_id, product_id) ON underwriting_cases FROM ${worker}`,
    );
    await knex.raw(`GRANT INSERT ON underwriting_cases TO ${worker}`);
  }
  await knex.raw(`
  DROP TRIGGER IF EXISTS trg_underwriting_decisions_checker_on_referral ON underwriting_decisions;
  DROP FUNCTION IF EXISTS underwriting_checker_on_referral();
  CREATE OR REPLACE FUNCTION underwriting_case_limit() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status <> 'NEW' AND (
      NEW.amount_minor IS DISTINCT FROM OLD.amount_minor OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.approval_limit_minor IS DISTINCT FROM OLD.approval_limit_minor
    ) THEN
      RAISE EXCEPTION 'the amount and approval limit of a queued case are fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.outcome IN ('APPROVED', 'CONDITIONALLY_APPROVED') AND NEW.approval_limit_minor IS NOT NULL
      AND NEW.amount_minor > NEW.approval_limit_minor
      AND (TG_OP = 'INSERT' OR OLD.outcome IS DISTINCT FROM NEW.outcome OR OLD.checker_id IS DISTINCT FROM NEW.checker_id)
      AND NOT EXISTS (
        SELECT 1 FROM underwriting_decisions d
        WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.id
          AND d.kind = 'CHECKER_APPROVE' AND d.decided_by = NEW.checker_id
      ) THEN
      RAISE EXCEPTION 'an approval above the maker approval limit needs a recorded checker approval'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  `);
}
