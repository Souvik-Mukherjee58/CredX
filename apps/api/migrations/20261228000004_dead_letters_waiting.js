// How many outbox dead letters wait for a person, for /metrics (expand-only). Every tenant's are counted, so it is a
// reviewed SECURITY DEFINER platform function like credx_outbox_stats; it returns one number. The API role executes it.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION credx_outbox_dead_letters_waiting() RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ DECLARE result bigint; BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    SELECT count(*) INTO result FROM outbox_dead_letters WHERE replayed_at IS NULL;
    PERFORM set_config('app.scope', '', true);
    RETURN result;
  END $fn$;
  REVOKE ALL ON FUNCTION credx_outbox_dead_letters_waiting() FROM PUBLIC;
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length > 0)
    await knex.raw(`GRANT EXECUTE ON FUNCTION credx_outbox_dead_letters_waiting() TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP FUNCTION IF EXISTS credx_outbox_dead_letters_waiting()');
}
