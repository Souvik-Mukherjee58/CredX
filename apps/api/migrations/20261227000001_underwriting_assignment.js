// Finish run, task 1 (expand-only): a case may change hands (assign, or release when its member leaves), so the database
// now refuses the two ways a reassignment could let one person act as both maker and checker:
// - a checker decision (approve or return) by anyone who referred the same case earlier: trigger, because the earlier
//   makers live in the append-only decision history, not on the case row;
// - a case whose checker is its current assignee: CHECK constraint, NOT VALID (rows written before are kept as they were).
// The underwriting:decide permission check on an assignee stays in the service: role grants are data, not schema.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION underwriting_checker_not_earlier_maker() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.kind IN ('CHECKER_APPROVE', 'CHECKER_RETURN') AND EXISTS (
      SELECT 1 FROM underwriting_decisions d
      WHERE d.organization_id = NEW.organization_id AND d.case_id = NEW.case_id
        AND d.kind = 'REFER_TO_CHECKER' AND d.decided_by = NEW.decided_by
    ) THEN
      RAISE EXCEPTION 'a checker decision by an earlier maker of the case' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_underwriting_decisions_checker_not_earlier_maker BEFORE INSERT ON underwriting_decisions
  FOR EACH ROW EXECUTE FUNCTION underwriting_checker_not_earlier_maker();
  ALTER TABLE underwriting_cases ADD CONSTRAINT ck_underwriting_cases_checker_not_assignee
    CHECK (checker_id IS NULL OR assignee_id IS NULL OR checker_id <> assignee_id) NOT VALID;
  CREATE INDEX idx_underwriting_cases_organization_id_assignee_id
    ON underwriting_cases (organization_id, assignee_id) WHERE status = 'CLAIMED';
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  DROP INDEX IF EXISTS idx_underwriting_cases_organization_id_assignee_id;
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS ck_underwriting_cases_checker_not_assignee;
  DROP TRIGGER IF EXISTS trg_underwriting_decisions_checker_not_earlier_maker ON underwriting_decisions;
  DROP FUNCTION IF EXISTS underwriting_checker_not_earlier_maker();
  `);
}
