// Finish run, task 3 (expand-only): the maker approval limit, an owner product decision.
// - loan_products.maker_approval_limit_minor: optional; NULL means no limit (the earlier behaviour).
// - underwriting_cases.amount_minor, currency, approval_limit_minor: copied from the application and its product when the
//   case is queued, then fixed: a limit changed later does not change a queued case.
// - Above the copied limit an approval needs a checker who recorded a CHECKER_APPROVE decision on the case: CHECK
//   constraint (NOT VALID: rows written before are kept as they were) and a trigger, so direct SQL cannot bypass it.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  ALTER TABLE loan_products ADD COLUMN maker_approval_limit_minor BIGINT;
  ALTER TABLE loan_products ADD CONSTRAINT ck_loan_products_maker_approval_limit
    CHECK (maker_approval_limit_minor IS NULL OR maker_approval_limit_minor >= 0);

  ALTER TABLE underwriting_cases ADD COLUMN amount_minor BIGINT;
  ALTER TABLE underwriting_cases ADD COLUMN currency TEXT;
  ALTER TABLE underwriting_cases ADD COLUMN approval_limit_minor BIGINT;
  ALTER TABLE underwriting_cases ADD CONSTRAINT ck_underwriting_cases_limit_has_amount
    CHECK (approval_limit_minor IS NULL OR (amount_minor IS NOT NULL AND currency IS NOT NULL));
  ALTER TABLE underwriting_cases ADD CONSTRAINT ck_underwriting_cases_approval_limit
    CHECK (outcome IS NULL OR outcome NOT IN ('APPROVED','CONDITIONALLY_APPROVED') OR approval_limit_minor IS NULL
      OR amount_minor <= approval_limit_minor OR checker_id IS NOT NULL) NOT VALID;

  CREATE FUNCTION underwriting_case_limit() RETURNS trigger LANGUAGE plpgsql AS $$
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
  CREATE TRIGGER trg_underwriting_cases_limit BEFORE INSERT OR UPDATE ON underwriting_cases
  FOR EACH ROW EXECUTE FUNCTION underwriting_case_limit();
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  DROP TRIGGER IF EXISTS trg_underwriting_cases_limit ON underwriting_cases;
  DROP FUNCTION IF EXISTS underwriting_case_limit();
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS ck_underwriting_cases_approval_limit;
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS ck_underwriting_cases_limit_has_amount;
  ALTER TABLE underwriting_cases DROP COLUMN IF EXISTS approval_limit_minor;
  ALTER TABLE underwriting_cases DROP COLUMN IF EXISTS currency;
  ALTER TABLE underwriting_cases DROP COLUMN IF EXISTS amount_minor;
  ALTER TABLE loan_products DROP CONSTRAINT IF EXISTS ck_loan_products_maker_approval_limit;
  ALTER TABLE loan_products DROP COLUMN IF EXISTS maker_approval_limit_minor;
  `);
}
