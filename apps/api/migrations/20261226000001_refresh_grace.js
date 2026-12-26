// SDE-3 hardening, task 2 (expand-only): the refresh grace window. replaced_at records when a token was rotated, so a
// second presentation within GRACE_MS (two tabs of one browser) can be told apart from a later reuse; grace_reissues
// caps how many extra successors one token may get inside that window.
/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  ALTER TABLE refresh_tokens ADD COLUMN replaced_at TIMESTAMPTZ;
  ALTER TABLE refresh_tokens ADD COLUMN grace_reissues INT NOT NULL DEFAULT 0;
  ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_grace_reissues CHECK (grace_reissues >= 0);
  ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_replaced_pair
    CHECK (replaced_at IS NULL OR replaced_by IS NOT NULL);
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  ALTER TABLE refresh_tokens DROP CONSTRAINT IF EXISTS ck_refresh_tokens_replaced_pair;
  ALTER TABLE refresh_tokens DROP CONSTRAINT IF EXISTS ck_refresh_tokens_grace_reissues;
  ALTER TABLE refresh_tokens DROP COLUMN IF EXISTS grace_reissues;
  ALTER TABLE refresh_tokens DROP COLUMN IF EXISTS replaced_at;
  `);
}
