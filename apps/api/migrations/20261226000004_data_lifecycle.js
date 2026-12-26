// SDE-3 hardening, task 6 (expand-only): the two retention deletes span tenants, so they are reviewed SECURITY DEFINER
// functions like the others of migration 20261226000002. Each deletes one small batch, takes rows with FOR UPDATE SKIP
// LOCKED (two workers never wait for or double-count each other), and opens the platform scope for its statement only.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';
const OPEN = "PERFORM set_config('app.scope', 'platform', true);";
const CLOSE = "PERFORM set_config('app.scope', '', true);";

/**
 * @param {string} name @param {string} signature @param {string} batch a SELECT ... FOR UPDATE SKIP LOCKED of one
 * batch, materialized once (a LIMIT subquery inside IN may be rescanned and delete more than one batch)
 * @param {string} statement the DELETE that joins the batch as b
 */
const purge = (name, signature, batch, statement) => `
  CREATE FUNCTION ${name}(${signature}) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ DECLARE result integer; BEGIN ${OPEN}
    WITH b AS MATERIALIZED (${batch}), d AS (${statement}) SELECT count(*)::int INTO result FROM d;
    ${CLOSE} RETURN result; END $fn$;
  REVOKE ALL ON FUNCTION ${name}(${signature}) FROM PUBLIC;`;

const FUNCTIONS = [
  // Published outbox rows older than p_before (the relay never touches a published row again).
  purge(
    'credx_purge_published_outbox',
    'p_before timestamptz, p_batch integer',
    `SELECT o.id FROM outbox_events o WHERE o.published_at < p_before
     ORDER BY o.published_at LIMIT LEAST(GREATEST(p_batch, 1), 5000) FOR UPDATE SKIP LOCKED`,
    'DELETE FROM outbox_events t USING b WHERE t.id = b.id RETURNING 1',
  ),
  // Idempotency records past their expiry (a later request with the key starts afresh anyway).
  purge(
    'credx_purge_expired_idempotency',
    'p_now timestamptz, p_batch integer',
    `SELECT k.organization_id, k.key FROM idempotency_keys k WHERE k.expires_at <= p_now
     ORDER BY k.expires_at LIMIT LEAST(GREATEST(p_batch, 1), 5000) FOR UPDATE SKIP LOCKED`,
    'DELETE FROM idempotency_keys t USING b WHERE t.organization_id = b.organization_id AND t.key = b.key RETURNING 1',
  ),
];

/** @param {string} f */
const signatureOf = (f) => /CREATE FUNCTION (\w+\([^)]*\))/.exec(f)?.[1];

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(FUNCTIONS.join('\n'));
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length === 0) return;
  await knex.raw(`GRANT EXECUTE ON FUNCTION ${FUNCTIONS.map(signatureOf).join(', ')} TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  for (const f of FUNCTIONS) await knex.raw(`DROP FUNCTION IF EXISTS ${signatureOf(f)}`);
}
