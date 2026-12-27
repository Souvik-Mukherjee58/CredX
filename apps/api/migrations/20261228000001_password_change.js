// Password change (expand-only): a session may end because its user changed the password, and one platform function ends
// every live session of that user, in every organization, except the family the change was made from.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const SIGNATURE = 'credx_revoke_other_sessions(p_user uuid, p_keep_family uuid, p_reason text)';
const REASONS = "'LOGOUT','LOGOUT_ALL','REUSE_DETECTED','USER_DEACTIVATED','ORG_SUSPENDED','PASSWORD_RESET'";

/** The new check is added before the old one goes, and existing rows are checked without blocking writes. @param {string} reasons */
const allowReasons = (reasons) => `
  ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_revoked_reason_next
    CHECK (revoked_reason IS NULL OR revoked_reason IN (${reasons})) NOT VALID;
  ALTER TABLE refresh_tokens VALIDATE CONSTRAINT ck_refresh_tokens_revoked_reason_next;
  ALTER TABLE refresh_tokens DROP CONSTRAINT ck_refresh_tokens_revoked_reason;
  ALTER TABLE refresh_tokens RENAME CONSTRAINT ck_refresh_tokens_revoked_reason_next TO ck_refresh_tokens_revoked_reason;`;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(allowReasons(`${REASONS},'PASSWORD_CHANGED'`));
  await knex.raw(`
  CREATE FUNCTION ${SIGNATURE} RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ DECLARE result integer; BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    WITH r AS (UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = p_reason
      WHERE user_id = p_user AND revoked_at IS NULL AND family_id IS DISTINCT FROM p_keep_family RETURNING family_id)
      SELECT count(DISTINCT family_id)::int INTO result FROM r;
    PERFORM set_config('app.scope', '', true);
    RETURN result;
  END $fn$;
  REVOKE ALL ON FUNCTION ${SIGNATURE} FROM PUBLIC;
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length > 0) await knex.raw(`GRANT EXECUTE ON FUNCTION ${SIGNATURE} TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`DROP FUNCTION IF EXISTS ${SIGNATURE}`);
  await knex.raw(
    "UPDATE refresh_tokens SET revoked_reason = 'LOGOUT_ALL' WHERE revoked_reason = 'PASSWORD_CHANGED'",
  );
  await knex.raw(allowReasons(REASONS));
}
