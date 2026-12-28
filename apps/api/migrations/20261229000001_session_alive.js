// Sessions end at once (expand-only): the access check of every request also asks whether the session named by the token
// is still alive, in the same round trip. The function it replaces, credx_session_access, stays for API processes of the
// earlier release during a rollout. A session is a family of refresh tokens: revoking it marks every one of its rows, so
// one unrevoked row means it is alive (idx_refresh_tokens_family_id finds it).

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const SIGNATURE = 'credx_live_session(p_org uuid, p_user uuid, p_session uuid)';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION ${SIGNATURE}
  RETURNS TABLE (alive boolean, role_version integer, role_name text, permissions text[])
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    RETURN QUERY
      SELECT m.status = 'ACTIVE' AND o.status = 'ACTIVE' AND EXISTS (
               SELECT 1 FROM refresh_tokens t
               WHERE t.family_id = p_session AND t.organization_id = p_org AND t.user_id = p_user
                 AND t.revoked_at IS NULL AND t.family_expires_at > now()),
             m.role_version, r.name,
             ARRAY(SELECT rp.permission FROM role_permissions rp WHERE rp.role_id = m.role_id ORDER BY rp.permission)
      FROM memberships m JOIN roles r ON r.id = m.role_id JOIN organizations o ON o.id = m.organization_id
      WHERE m.organization_id = p_org AND m.user_id = p_user;
    PERFORM set_config('app.scope', '', true);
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
