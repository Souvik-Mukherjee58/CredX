// Task 8 (expand-only): indexes the query plans justified on a large synthetic data set (2M credit scores, 2M outbox
// rows, 200 tenants). Built CONCURRENTLY, so writes are never blocked; that cannot run inside a transaction.
// - The /metrics drift gauge reads the most recent bins of one model version over every tenant: a parallel sequential
//   scan of credit_scores and a sort, 296 ms (served model) and 263 ms (shadow model) per scrape.
// - Under row-level security a condition on shadow->>'version' cannot be an index condition: the policy is a security
//   barrier and ->> is not leakproof. So the shadow model's version gets its own column, filled from the JSON for
//   existing rows and written with every new score.
// - The outbox purge takes the oldest published rows: a sequential scan of outbox_events and a 76 MB on-disk sort,
//   1.5 s per batch.
export const config = { transaction: false };

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw('ALTER TABLE credit_scores ADD COLUMN IF NOT EXISTS shadow_version TEXT');
  // credit_scores is append-only for the application role; the owner fills the column for rows written before it.
  await knex.raw(`SET app.scope = 'platform'`);
  await knex.raw(`UPDATE credit_scores SET shadow_version = shadow->>'version'
    WHERE shadow IS NOT NULL AND shadow_version IS NULL`);
  await knex.raw(`RESET app.scope`);
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_credit_scores_model_version_created_at
    ON credit_scores (model_version, created_at DESC) WHERE model_version IS NOT NULL`);
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_credit_scores_shadow_version_created_at
    ON credit_scores (shadow_version, created_at DESC) WHERE shadow_version IS NOT NULL`);
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_outbox_events_published_at
    ON outbox_events (published_at) WHERE published_at IS NOT NULL`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP INDEX CONCURRENTLY IF EXISTS idx_outbox_events_published_at');
  await knex.raw('DROP INDEX CONCURRENTLY IF EXISTS idx_credit_scores_shadow_version_created_at');
  await knex.raw('DROP INDEX CONCURRENTLY IF EXISTS idx_credit_scores_model_version_created_at');
  await knex.raw('ALTER TABLE credit_scores DROP COLUMN IF EXISTS shadow_version');
}
