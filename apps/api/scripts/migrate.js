// Runs knex migrations as the migration role (MIGRATION_DATABASE_URL).
// Usage: node scripts/migrate.js [latest | rollback | rollback-all --yes]
// - latest (the default): applies every pending migration as one batch.
// - rollback: undoes the latest batch only.
// - rollback-all: undoes every migration, which drops every table and its data. It refuses to run without --yes, and
//   always refuses when NODE_ENV=production.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from '../src/platform/db.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
/** @typedef {'latest' | 'rollback' | 'rollback-all'} Command */
/** @type {readonly Command[]} */
export const COMMANDS = Object.freeze(['latest', 'rollback', 'rollback-all']);

export class MigrateRefusedError extends Error {}

/**
 * rollback-all destroys every table: only with an explicit --yes, and never in production.
 * @param {{ yes?: boolean, nodeEnv?: string }} opts
 */
export function assertRollbackAllAllowed({ yes = false, nodeEnv }) {
  if (nodeEnv === 'production')
    throw new MigrateRefusedError('rollback-all is refused when NODE_ENV=production');
  if (!yes)
    throw new MigrateRefusedError(
      'rollback-all drops every table and its data: run it again with --yes to confirm',
    );
}

/** @param {string[]} args the arguments after the script @returns {{ command: Command, yes: boolean }} */
export function parseArgs(args) {
  const positional = args.filter((a) => !a.startsWith('--'));
  const flags = args.filter((a) => a.startsWith('--'));
  const unknownFlag = flags.find((f) => f !== '--yes');
  if (unknownFlag) throw new MigrateRefusedError(`unknown option ${unknownFlag}`);
  if (positional.length > 1) throw new MigrateRefusedError('give one command');
  const asked = positional[0] ?? 'latest';
  const command = COMMANDS.find((c) => c === asked);
  if (!command) throw new MigrateRefusedError(`unknown command ${asked}: use ${COMMANDS.join(', ')}`);
  return { command, yes: flags.includes('--yes') };
}

/**
 * Drops indexes that a stopped migration left half built. No query uses them, and the migration, which runs again, would
 * take an index of that name for finished (IF NOT EXISTS). @param {import('knex').Knex} db
 */
async function dropUnfinishedIndexes(db) {
  const { rows } = await db.raw(
    `SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE NOT i.indisvalid AND c.relnamespace = current_schema()::regnamespace`,
  );
  for (const { name } of rows) await db.raw('DROP INDEX CONCURRENTLY IF EXISTS ??', [name]);
}

/**
 * One migration process at a time, until this connection closes. knex has a lock of its own, but takes it after the
 * unfinished indexes are dropped, and the other process may still be building one of them. Refused, never waited for:
 * a waiting statement would hold up the other's CREATE INDEX CONCURRENTLY. @param {import('knex').Knex} db
 */
async function assertAlone(db) {
  const { rows } = await db.raw("SELECT pg_try_advisory_lock(hashtext('credx-migrate')) AS alone");
  if (!rows[0].alone) throw new Error('another migration is running; try again when it has ended');
}

/**
 * A killed migration leaves the lock of knex taken for good, and every later one would be refused. Called with the lock
 * of assertAlone, so no process of this version is at work. The previous version takes only the lock of knex: it keeps it
 * while another session of the migration role holds any lock of PostgreSQL, as every statement and transaction does. (A
 * session's locks end together, but a killed one is still listed as active for a moment after that.)
 * @param {import('knex').Knex} db @param {object} config
 */
async function freeAbandonedLock(db, config) {
  const { rows } = await db.raw(
    `SELECT count(*)::int AS busy FROM pg_locks JOIN pg_stat_activity USING (pid)
     WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()`,
  );
  if (rows[0].busy === 0) await db.migrate.forceFreeMigrationsLock(config);
}

/**
 * @param {string} url @param {Command} [command]
 * @param {{ yes?: boolean, nodeEnv?: string }} [opts] for rollback-all only
 * @returns {Promise<string[]>} the migrations applied or undone
 */
export async function migrate(url, command = 'latest', opts = {}) {
  if (command === 'rollback-all') assertRollbackAllAllowed(opts);
  const db = createDb(url, 1);
  try {
    await assertAlone(db);
    const config = { directory: dir, loadExtensions: ['.js'] };
    await freeAbandonedLock(db, config);
    if (command === 'latest') {
      const [, pending] = await db.migrate.list(config);
      if (pending.length > 0) await dropUnfinishedIndexes(db);
      return (await db.migrate.latest(config))[1];
    }
    // Undoing a migration may have to change rows, and row-level security hides every tenant's from the owner as well.
    // The pool holds one connection, so the setting reaches every migration.
    await db.raw("SET app.scope = 'platform'");
    return (await db.migrate.rollback(config, command === 'rollback-all'))[1];
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.MIGRATION_DATABASE_URL;
  try {
    if (!url) throw new MigrateRefusedError('MIGRATION_DATABASE_URL is required');
    const { command, yes } = parseArgs(process.argv.slice(2));
    const log = await migrate(url, command, { yes, nodeEnv: process.env.NODE_ENV });
    console.log(`migrations ${command}: ${log.length ? log.join(', ') : 'none'}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`migration ${err instanceof MigrateRefusedError ? 'refused' : 'failed'}: ${message}`);
    process.exit(err instanceof MigrateRefusedError ? 2 : 1);
  }
}
