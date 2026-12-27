// Idempotency lookup in one round trip (expand-only): the function sets the tenant for its own statement's transaction
// and reads the live record. It runs with the caller's rights (SECURITY INVOKER), so row-level security still decides
// which rows it sees. The previous API version does not call it and keeps working.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const SIGNATURE = 'credx_idempotency_record(p_org uuid, p_key text, p_now timestamptz)';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION ${SIGNATURE}
  RETURNS TABLE (request_hash bytea, response_status integer, response_body jsonb)
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp
  AS $fn$ BEGIN
    PERFORM set_config('app.org_id', p_org::text, true);
    RETURN QUERY SELECT k.request_hash, k.response_status::integer, k.response_body FROM idempotency_keys k
      WHERE k.organization_id = p_org AND k.key = p_key AND k.expires_at > p_now;
  END $fn$;
  REVOKE ALL ON FUNCTION ${SIGNATURE} FROM PUBLIC;
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length > 0) await knex.raw(`GRANT EXECUTE ON FUNCTION ${SIGNATURE} TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`DROP FUNCTION IF EXISTS ${SIGNATURE}`);
}
