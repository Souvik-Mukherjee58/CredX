// Finish run, task 10 (expand-only): the age of the oldest unclaimed underwriting case, for /metrics. The cases of every
// tenant are read, so it is a reviewed SECURITY DEFINER platform function like credx_outbox_stats (migration
// 20261226000002): it opens app.scope for its one statement, closes it before returning, and returns a timestamp only.
// Unclaimed: NEW (waiting for assessment) or QUEUED (waiting for an underwriter). The API role executes it.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION credx_oldest_unclaimed_case() RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$
  DECLARE oldest timestamptz;
  BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    SELECT min(c.created_at) INTO oldest FROM underwriting_cases c WHERE c.status IN ('NEW', 'QUEUED');
    PERFORM set_config('app.scope', '', true);
    RETURN oldest;
  END $fn$;
  REVOKE ALL ON FUNCTION credx_oldest_unclaimed_case() FROM PUBLIC;
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length > 0)
    await knex.raw(`GRANT EXECUTE ON FUNCTION credx_oldest_unclaimed_case() TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP FUNCTION IF EXISTS credx_oldest_unclaimed_case()');
}
