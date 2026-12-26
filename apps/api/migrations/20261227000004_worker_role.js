// Finish run, task 7 (expand-only): a separate database role for the worker, credx_worker, with only the access the
// outbox relay, the submission consumer and the retention jobs need; the relay and retention functions are taken away
// from the API role. The role itself is cluster-wide, so it is created outside migrations (local and CI:
// infra/compose/postgres/init.sql; an existing database: docs/operations/runbooks.md "Add the worker database role").
// This migration refuses to run until it exists, so a deploy that skipped that step fails here, before the rollout.
// - Tables: what each job touches, nothing more. Row locks (FOR UPDATE) need an UPDATE privilege on some column, so
//   loan_applications and underwriting_cases get UPDATE on updated_at only: the worker can lock them, not change them.
// - Functions: credx_outbox_claim, credx_purge_published_outbox and credx_purge_expired_idempotency, for the worker
//   only. The API keeps the functions its requests and /metrics call.
// Row-level security applies to credx_worker like any role without BYPASSRLS: every tenant query sets the tenant.

/** Role names, read when the migration runs. */
const roles = () => ({
  APP_ROLE: process.env.APP_DB_ROLE ?? 'credx_app',
  WORKER_ROLE: process.env.WORKER_DB_ROLE ?? 'credx_worker',
});

/** Worker-only platform functions. */
export const WORKER_FUNCTIONS = Object.freeze([
  'credx_outbox_claim(text, timestamptz, timestamptz, integer)',
  'credx_purge_published_outbox(timestamptz, integer)',
  'credx_purge_expired_idempotency(timestamptz, integer)',
]);

/** Table privileges of the worker: table -> privileges. */
const TABLES = {
  outbox_events: 'SELECT, UPDATE, DELETE',
  outbox_dead_letters: 'SELECT, INSERT, UPDATE', // the relay upserts a dead letter (replayed ones come back)
  processed_events: 'SELECT, INSERT',
  loan_applications: 'SELECT, UPDATE (updated_at)',
  underwriting_cases: 'SELECT, INSERT, UPDATE (updated_at)',
  audit_events: 'INSERT',
  audit_chain_heads: 'SELECT, UPDATE',
  documents: 'SELECT',
};

/** @param {import('knex').Knex} knex @param {string} role */
const roleExists = async (knex, role) =>
  (await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [role])).rows.length > 0;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  const { APP_ROLE, WORKER_ROLE } = roles();
  if (!(await roleExists(knex, WORKER_ROLE)))
    throw new Error(
      `role ${WORKER_ROLE} is missing: create it first (docs/operations/runbooks.md, "Add the worker database role")`,
    );
  const { rows } = await knex.raw('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = ?', [
    WORKER_ROLE,
  ]);
  if (rows[0].rolsuper || rows[0].rolbypassrls)
    throw new Error(
      `role ${WORKER_ROLE} must be NOSUPERUSER NOBYPASSRLS: row-level security applies to the worker`,
    );
  await knex.raw(`GRANT USAGE ON SCHEMA public TO ${WORKER_ROLE}`);
  for (const [table, privileges] of Object.entries(TABLES))
    await knex.raw(`GRANT ${privileges} ON ${table} TO ${WORKER_ROLE}`);
  const functions = WORKER_FUNCTIONS.join(', ');
  await knex.raw(`GRANT EXECUTE ON FUNCTION ${functions} TO ${WORKER_ROLE}`);
  if (await roleExists(knex, APP_ROLE))
    await knex.raw(`REVOKE EXECUTE ON FUNCTION ${functions} FROM ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  const { APP_ROLE, WORKER_ROLE } = roles();
  const functions = WORKER_FUNCTIONS.join(', ');
  if (await roleExists(knex, APP_ROLE))
    await knex.raw(`GRANT EXECUTE ON FUNCTION ${functions} TO ${APP_ROLE}`);
  if (!(await roleExists(knex, WORKER_ROLE))) return;
  await knex.raw(`REVOKE EXECUTE ON FUNCTION ${functions} FROM ${WORKER_ROLE}`);
  for (const table of Object.keys(TABLES)) await knex.raw(`REVOKE ALL ON ${table} FROM ${WORKER_ROLE}`);
  await knex.raw(`REVOKE USAGE ON SCHEMA public FROM ${WORKER_ROLE}`);
}
