// Review round 1 (expand-only): two maker-checker rules the database now enforces as well as the service.
// - A case that was referred to a checker (maker_id set) reaches an approval only with a checker (finding 5).
// - An approval against a DECLINE recommendation, or a rejection against an APPROVE one, is a flagged override with a
//   justification, whoever records it, maker or checker (finding 4; FR-UW-05).
// NOT VALID: enforced for every new or changed row; rows written before the rule are kept as they were (expand-only).
/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  ALTER TABLE underwriting_cases ADD CONSTRAINT ck_underwriting_cases_referred_needs_checker
    CHECK (outcome IS NULL OR outcome NOT IN ('APPROVED','CONDITIONALLY_APPROVED') OR maker_id IS NULL OR checker_id IS NOT NULL) NOT VALID;
  ALTER TABLE underwriting_decisions ADD CONSTRAINT ck_underwriting_decisions_override_flagged
    CHECK (NOT (
      (kind IN ('APPROVE','APPROVE_WITH_CONDITIONS','CHECKER_APPROVE') AND recommendation = 'DECLINE')
      OR (kind = 'REJECT' AND recommendation = 'APPROVE')
    ) OR (is_override AND justification IS NOT NULL)) NOT VALID;
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  ALTER TABLE underwriting_decisions DROP CONSTRAINT IF EXISTS ck_underwriting_decisions_override_flagged;
  ALTER TABLE underwriting_cases DROP CONSTRAINT IF EXISTS ck_underwriting_cases_referred_needs_checker;
  `);
}
