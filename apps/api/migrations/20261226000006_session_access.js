// Task 8 (expand-only): the access check of every authenticated request in one round trip. Under row-level security it
// had become a four-statement transaction (BEGIN, set_config, query, COMMIT) plus a Redis read, held on a pooled
// connection while the event loop was busy; the capacity test showed that pool wait as the bottleneck. This reviewed
// SECURITY DEFINER function returns only the membership of the (organization, user) pair taken from the verified access
// token: its status and role version, the role and its permissions, and the organization's status.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const SIGNATURE = 'credx_session_access(p_org uuid, p_user uuid)';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION ${SIGNATURE}
  RETURNS TABLE (status text, role_version integer, role_name text, org_status text, permissions text[])
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    RETURN QUERY
      SELECT m.status, m.role_version, r.name, o.status,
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
