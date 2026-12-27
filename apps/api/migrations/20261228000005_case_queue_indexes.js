// Two indexes the query plans asked for on a large synthetic data set (100 tenants, 990,000 applications, 890,000
// cases; the largest tenant has 100,000 applications). Built CONCURRENTLY, so writes are never blocked; that cannot run
// inside a transaction.
// - The queue without a status filter, oldest first, sorted every case of the tenant.
// - The /metrics age of the oldest unclaimed case read the cases of every tenant on each scrape.
export const config = { transaction: false };

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_underwriting_cases_organization_id_created_at_id
    ON underwriting_cases (organization_id, created_at, id)`);
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_underwriting_cases_unclaimed_created_at
    ON underwriting_cases (created_at) WHERE status IN ('NEW', 'QUEUED')`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP INDEX CONCURRENTLY IF EXISTS idx_underwriting_cases_unclaimed_created_at');
  await knex.raw('DROP INDEX CONCURRENTLY IF EXISTS idx_underwriting_cases_organization_id_created_at_id');
}
