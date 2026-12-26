// Finish run, task 4 (expand-only): confirming the conditions of a conditional approval.
// - underwriting_cases.conditions_met_by and conditions_met_at: who confirmed the conditions and when; only on a
//   conditionally approved case (CHECK), and fixed once set (trigger).
// - Above the maker approval limit copied to the case, no one who took part in the conditional approval (its maker,
//   anyone who referred the case, its checker) may confirm the conditions: trigger, from the append-only decisions.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  ALTER TABLE underwriting_cases ADD COLUMN conditions_met_by UUID;
  ALTER TABLE underwriting_cases ADD COLUMN conditions_met_at TIMESTAMPTZ;
  ALTER TABLE underwriting_cases ADD CONSTRAINT fk_underwriting_cases_conditions_met_by
    FOREIGN KEY (organization_id, conditions_met_by) REFERENCES memberships (organization_id, user_id);
  ALTER TABLE underwriting_cases ADD CONSTRAINT ck_underwriting_cases_conditions_met
    CHECK (conditions_met_by IS NULL OR (outcome = 'CONDITIONALLY_APPROVED' AND conditions_met_at IS NOT NULL));

  CREATE FUNCTION underwriting_case_conditions_met() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.conditions_met_by IS NOT NULL AND (
      NEW.conditions_met_by IS DISTINCT FROM OLD.conditions_met_by
      OR NEW.conditions_met_at IS DISTINCT FROM OLD.conditions_met_at
    ) THEN
      RAISE EXCEPTION 'the confirmation of conditions is fixed once recorded' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.conditions_met_by IS NULL AND NEW.conditions_met_by IS NOT NULL
      AND NEW.approval_limit_minor IS NOT NULL AND NEW.amount_minor > NEW.approval_limit_minor
      AND EXISTS (
        SELECT 1 FROM underwriting_decisions d
        WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.id
          AND d.kind IN ('APPROVE_WITH_CONDITIONS', 'REFER_TO_CHECKER', 'CHECKER_APPROVE')
          AND d.decided_by = NEW.conditions_met_by
      ) THEN
      RAISE EXCEPTION 'conditions above the maker approval limit cannot be confirmed by someone who took part in the approval'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_underwriting_cases_conditions_met BEFORE UPDATE ON underwriting_cases
  FOR EACH ROW EXECUTE FUNCTION underwriting_case_conditions_met();
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  DROP TRIGGER IF EXISTS trg_underwriting_cases_conditions_met ON underwriting_cases;
  DROP FUNCTION IF EXISTS underwriting_case_conditions_met();
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS ck_underwriting_cases_conditions_met;
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS fk_underwriting_cases_conditions_met_by;
  ALTER TABLE underwriting_cases DROP COLUMN IF EXISTS conditions_met_at;
  ALTER TABLE underwriting_cases DROP COLUMN IF EXISTS conditions_met_by;
  `);
}
