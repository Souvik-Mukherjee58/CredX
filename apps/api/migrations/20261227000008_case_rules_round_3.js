// Finish run, review round 3 (expand-only): the approval check of migration 000007 holds against every way round it.
// - loan_applications: a row is inserted as DRAFT only and never goes back to DRAFT, and its borrower is fixed with its
//   other terms once submitted (findings 1 and 2).
// - underwriting_cases: a case's application and product never change (finding 1).
// - The deferred approval check now also requires the deciding case's copied amount, currency and product to be the
//   application's own (a case queued before the copy existed has none to compare).
// - A referred case (maker_id set) reaches an approval only out of PENDING_APPROVAL with its checker's recorded
//   CHECKER_APPROVE decision, at any amount (finding 6).

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION loan_application_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'INSERT' AND NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'an application starts as DRAFT' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status <> 'DRAFT' AND NEW.status = 'DRAFT' THEN
      RAISE EXCEPTION 'an application never goes back to DRAFT' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status <> 'DRAFT' AND NEW.borrower_id IS DISTINCT FROM OLD.borrower_id THEN
      RAISE EXCEPTION 'an application''s borrower is fixed once submitted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_loan_applications_lifecycle BEFORE INSERT OR UPDATE ON loan_applications
  FOR EACH ROW EXECUTE FUNCTION loan_application_lifecycle();

  CREATE FUNCTION underwriting_case_belongs() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.application_id IS DISTINCT FROM OLD.application_id OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION 'a case belongs to its application and product for good' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.maker_id IS NOT NULL AND NEW.outcome IN ('APPROVED', 'CONDITIONALLY_APPROVED')
      AND (OLD.outcome IS DISTINCT FROM NEW.outcome OR OLD.checker_id IS DISTINCT FROM NEW.checker_id) THEN
      IF OLD.status <> 'PENDING_APPROVAL' OR NOT EXISTS (
        SELECT 1 FROM underwriting_decisions d
        WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.id
          AND d.kind = 'CHECKER_APPROVE' AND d.decided_by = NEW.checker_id
      ) THEN
        RAISE EXCEPTION 'a referred case is approved only by its checker''s recorded decision' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_underwriting_cases_belongs BEFORE UPDATE ON underwriting_cases
  FOR EACH ROW EXECUTE FUNCTION underwriting_case_belongs();

  CREATE OR REPLACE FUNCTION loan_application_approval_has_decision() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE c record;
  BEGIN
    SELECT status, outcome, conditions_met_by, amount_minor, currency, product_id INTO c FROM underwriting_cases
      WHERE organization_id = NEW.organization_id AND application_id = NEW.id;
    IF c IS NULL OR c.status <> 'DECIDED'
      OR c.product_id IS DISTINCT FROM NEW.product_id
      OR (c.amount_minor IS NOT NULL AND (c.amount_minor <> NEW.amount_minor OR c.currency IS DISTINCT FROM NEW.currency))
      OR (NEW.status = 'CONDITIONALLY_APPROVED' AND c.outcome <> 'CONDITIONALLY_APPROVED')
      OR (NEW.status = 'APPROVED' AND OLD.status = 'CONDITIONALLY_APPROVED' AND c.conditions_met_by IS NULL)
      OR (NEW.status = 'APPROVED' AND OLD.status <> 'CONDITIONALLY_APPROVED' AND c.outcome <> 'APPROVED') THEN
      RAISE EXCEPTION 'an application is approved only with a matching case decision' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
  END $$;
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  CREATE OR REPLACE FUNCTION loan_application_approval_has_decision() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE c record;
  BEGIN
    SELECT status, outcome, conditions_met_by INTO c FROM underwriting_cases
      WHERE organization_id = NEW.organization_id AND application_id = NEW.id;
    IF c IS NULL OR c.status <> 'DECIDED'
      OR (NEW.status = 'CONDITIONALLY_APPROVED' AND c.outcome <> 'CONDITIONALLY_APPROVED')
      OR (NEW.status = 'APPROVED' AND OLD.status = 'CONDITIONALLY_APPROVED' AND c.conditions_met_by IS NULL)
      OR (NEW.status = 'APPROVED' AND OLD.status <> 'CONDITIONALLY_APPROVED' AND c.outcome <> 'APPROVED') THEN
      RAISE EXCEPTION 'an application is approved only with a matching case decision' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
  END $$;
  DROP TRIGGER IF EXISTS trg_underwriting_cases_belongs ON underwriting_cases;
  DROP FUNCTION IF EXISTS underwriting_case_belongs();
  DROP TRIGGER IF EXISTS trg_loan_applications_lifecycle ON loan_applications;
  DROP FUNCTION IF EXISTS loan_application_lifecycle();
  `);
}
