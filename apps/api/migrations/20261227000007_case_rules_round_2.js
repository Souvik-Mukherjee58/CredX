// Finish run, review round 2 (expand-only): the approval lives on loan_applications, so the database now ties it to the
// case's decision, and a case moves only along its real transitions.
// - loan_applications: amount, currency, product and tenure are fixed once the application leaves DRAFT; and an
//   application reaches APPROVED or CONDITIONALLY_APPROVED only with a matching decided case (checked at commit, a
//   deferred constraint trigger: the service writes the application and then the case in one transaction). APPROVED
//   after CONDITIONALLY_APPROVED needs the case's conditions confirmed. Rows already decided are not touched.
// - underwriting_cases: each status change must be one of the transitions the service makes; DECIDED and CLOSED are
//   final (their status, outcome, maker, checker and assignee never change; conditions_met_* may be set once).

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION loan_application_terms_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.status <> 'DRAFT' AND (
      NEW.amount_minor IS DISTINCT FROM OLD.amount_minor OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.tenure_months IS DISTINCT FROM OLD.tenure_months
    ) THEN
      RAISE EXCEPTION 'an application''s amount, currency, product and tenure are fixed once submitted'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_loan_applications_terms_fixed BEFORE UPDATE ON loan_applications
  FOR EACH ROW EXECUTE FUNCTION loan_application_terms_fixed();

  CREATE FUNCTION loan_application_approval_has_decision() RETURNS trigger LANGUAGE plpgsql AS $$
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
  CREATE CONSTRAINT TRIGGER trg_loan_applications_approval_has_decision
    AFTER UPDATE OF status ON loan_applications DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.status IN ('APPROVED', 'CONDITIONALLY_APPROVED') AND NEW.status IS DISTINCT FROM OLD.status)
    EXECUTE FUNCTION loan_application_approval_has_decision();

  CREATE FUNCTION underwriting_case_flow() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.status IN ('DECIDED', 'CLOSED') AND (
      NEW.status IS DISTINCT FROM OLD.status OR NEW.outcome IS DISTINCT FROM OLD.outcome
      OR NEW.maker_id IS DISTINCT FROM OLD.maker_id OR NEW.checker_id IS DISTINCT FROM OLD.checker_id
      OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
    ) THEN
      RAISE EXCEPTION 'a case cannot move from % to % (it is final)', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
      (OLD.status = 'NEW' AND NEW.status IN ('QUEUED', 'CLOSED'))
      OR (OLD.status = 'QUEUED' AND NEW.status IN ('CLAIMED', 'CLOSED'))
      OR (OLD.status = 'CLAIMED' AND NEW.status IN ('QUEUED', 'PENDING_APPROVAL', 'DECIDED', 'CLOSED'))
      OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('CLAIMED', 'QUEUED', 'DECIDED'))
    ) THEN
      RAISE EXCEPTION 'a case cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_underwriting_cases_flow BEFORE UPDATE ON underwriting_cases
  FOR EACH ROW EXECUTE FUNCTION underwriting_case_flow();
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  DROP TRIGGER IF EXISTS trg_underwriting_cases_flow ON underwriting_cases;
  DROP FUNCTION IF EXISTS underwriting_case_flow();
  DROP TRIGGER IF EXISTS trg_loan_applications_approval_has_decision ON loan_applications;
  DROP FUNCTION IF EXISTS loan_application_approval_has_decision();
  DROP TRIGGER IF EXISTS trg_loan_applications_terms_fixed ON loan_applications;
  DROP FUNCTION IF EXISTS loan_application_terms_fixed();
  `);
}
