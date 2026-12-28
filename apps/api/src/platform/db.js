// PostgreSQL through knex (ADR-0012, no ORM). Every tenant query runs inside inTenantTx or inOrgTx, which open a
// transaction and set app.org_id. Row-level security (migration 20261226000002) is enabled and forced on every tenant
// table: a query outside a tenant sees no tenant row, and a forgotten organization filter still reaches only the
// current tenant. Platform-wide reads go through the reviewed SECURITY DEFINER functions of that migration.
import knex from 'knex';
import pg from 'pg';
import { AppError } from '@credx/contracts/errors';
import { requireOrgId } from './context.js';
import { isUuid } from './ids.js';
import { closeWhenSilent } from './silent-connection.js';
import { TenantClient } from './tenant-client.js';
import { errorFields, quietly } from './logger.js';

// BIGINT (money) and NUMERIC (rates, ratios) stay strings; they become BigInt only through contracts helpers.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => v);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => v);
// DATE stays a YYYY-MM-DD business date, never a Date in the server's zone (NFR-FIN-06).
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

/** @typedef {import('knex').Knex} Knex */
/** @typedef {import('knex').Knex.Transaction} Tx */

/**
 * How long PostgreSQL work may take: connecting, waiting for a pooled connection, one statement, one row or advisory
 * lock, and a transaction in which nothing runs.
 * @typedef {{ connectMs: number, acquireMs: number, statementMs: number, lockMs: number, idleTransactionMs: number }} DatabaseLimits
 */

/** Reports a connection that could not be opened. knex would print it, once per attempt. @param {Knex} db @param {import('pino').Logger} logger */
function reportPoolErrors(db, logger) {
  const report = quietly();
  db.client.pool.on('createFail', (/** @type {number} */ _id, /** @type {unknown} */ err) =>
    report((suppressed) =>
      logger.warn({ store: 'postgres', err: errorFields(err), suppressed }, 'database connection failed'),
    ),
  );
}
const silent = () => undefined;

/**
 * @param {string} url @param {number} [max] @param {DatabaseLimits} [limits] none for migrations and long checks
 * @param {import('pino').Logger} [logger] @returns {Knex}
 */
export function createDb(url, max = 10, limits, logger) {
  if (!limits) return knex({ client: TenantClient, connection: url, pool: { min: 0, max } });
  /** @type {import('knex').Knex.PgConnectionConfig & { lock_timeout: number }} */
  const connection = {
    connectionString: url,
    connectionTimeoutMillis: limits.connectMs,
    statement_timeout: limits.statementMs,
    lock_timeout: limits.lockMs,
    idle_in_transaction_session_timeout: limits.idleTransactionMs,
  };
  /** @param {unknown} conn @param {(err: unknown, conn: unknown) => void} done */
  const afterCreate = (conn, done) => {
    closeWhenSilent(conn, limits.statementMs);
    done(null, conn);
  };
  const db = knex({
    client: TenantClient,
    connection,
    pool: { min: 0, max, afterCreate },
    acquireConnectionTimeout: limits.acquireMs,
    ...(logger ? { log: { warn: silent, error: silent, deprecate: silent, debug: silent } } : {}),
  });
  if (logger) reportPoolErrors(db, logger);
  return db;
}

/**
 * @template T
 * @param {Knex} db
 * @param {(tx: Tx, orgId: string) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function inTenantTx(db, fn) {
  const orgId = requireOrgId();
  return inOrgTx(db, orgId, (tx) => fn(tx, orgId));
}

/** Sets the tenant of an open transaction (registration, where the tenant is created inside it). @param {Tx} tx @param {string} orgId */
export async function setTenant(tx, orgId) {
  await tx.raw("select set_config('app.org_id', ?, true)", [orgId]);
}

/**
 * Same as inTenantTx for an explicitly given tenant (registration, login, jobs that restore a context).
 * @template T
 * @param {Knex} db @param {string} orgId @param {(tx: Tx) => Promise<T>} fn @returns {Promise<T>}
 */
export async function inOrgTx(db, orgId, fn) {
  // Any other client would ignore the tenant, and every read would find nothing.
  if (!(db.client instanceof TenantClient)) throw new Error('This connection was not opened by createDb.');
  /** @type {import('./tenant-client.js').TenantConfig} */
  const tenant = { orgId };
  return db.transaction(fn, tenant);
}

/** @param {unknown} err @param {string} constraint */
export function isUniqueViolation(err, constraint) {
  if (!(err instanceof Error) || !('code' in err) || err.code !== '23505') return false;
  return !constraint || ('constraint' in err && err.constraint === constraint);
}

// Cursor pagination on (created_at, id) (08 Pagination).
/** @param {Date} createdAt @param {string} id @param {string} sort */
export function encodeCursor(createdAt, id, sort) {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id, sort])).toString('base64url');
}

/** Exactly what Date#toISOString writes for years 1970 to 9999. */
const ISO_UTC = /^(\d{4})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * A cursor timestamp: the exact ISO form encodeCursor writes, a real calendar instant (it round-trips, so 2026-02-30 is
 * refused), and a year PostgreSQL accepts and a row can have (1970 to 9999; signed or six-digit years never match).
 * @param {string} v
 */
const isIsoTimestamp = (v) => {
  const m = ISO_UTC.exec(v);
  if (!m || Number(m[1]) < 1970) return false;
  return new Date(Date.parse(v)).toISOString() === v;
};

/** @param {string | undefined} cursor @param {string} sort @returns {{ createdAt: string, id: string } | null} */
export function decodeCursor(cursor, sort) {
  if (!cursor) return null;
  try {
    const [createdAt, id, s] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    // Only what encodeCursor writes: an ISO timestamp that round-trips exactly (PostgreSQL rejects dates JavaScript
    // rolls over, such as 2026-02-30) and a UUID id; anything else is 400, never a database error.
    const validDate = typeof createdAt === 'string' && isIsoTimestamp(createdAt);
    if (s !== sort || !validDate || typeof id !== 'string' || !isUuid(id)) throw new Error('bad');
    return { createdAt, id };
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Malformed cursor.', [
      { path: 'cursor', message: 'Malformed cursor.' },
    ]);
  }
}

/** @typedef {{ limit: number, cursor?: string, sort: string }} PageRequest */
/** @template R @typedef {{ rows: R[], nextCursor: string | null }} Page */
/** @template R @typedef {{ table: string, timeColumn?: string, timeOf: (row: R) => Date }} PageKeys */

/**
 * Applies keyset pagination to a query on `table` and returns one page plus the next cursor.
 * @template {{ id: string }} R
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {PageRequest} page
 * @param {PageKeys<R>} keys
 * @returns {Promise<Page<R>>}
 */
export async function paginate(query, page, { table, timeColumn = 'created_at', timeOf }) {
  const desc = page.sort.startsWith('-');
  const after = decodeCursor(page.cursor, page.sort);
  if (after) {
    query.whereRaw(`(${table}.${timeColumn}, ${table}.id) ${desc ? '<' : '>'} (?, ?)`, [
      after.createdAt,
      after.id,
    ]);
  }
  const dir = desc ? 'desc' : 'asc';
  /** @type {R[]} */
  const rows = await query
    .orderBy([
      { column: `${table}.${timeColumn}`, order: dir },
      { column: `${table}.id`, order: dir },
    ])
    .limit(page.limit + 1);
  const more = rows.length > page.limit;
  const pageRows = more ? rows.slice(0, page.limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return { rows: pageRows, nextCursor: more && last ? encodeCursor(timeOf(last), last.id, page.sort) : null };
}

/**
 * The store is down, restarting, read-only (a standby after a failover) or out of disk, memory or connections: not a
 * bug in the request (ADR-0021).
 */
const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  ...['ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'], // its name or address is gone, as in a stopped container
  'EPIPE',
  '57P01',
  '57P02',
  '57P03',
  '25P03',
  '25006',
  '53100',
  '53200',
  '53300',
  ...['08000', '08001', '08003', '08006'],
]);
/** By name: knex's pool, and the MongoDB driver's connection failures, which have no code. */
const UNAVAILABLE_NAMES = new Set(['KnexTimeoutError', 'MongoNetworkError', 'MongoNetworkTimeoutError']);
// pg words a dropped socket in several ways, and mongodb a server it has not reached; the connection failed, not the query.
const UNAVAILABLE_MESSAGES =
  /Connection terminated|Connection ended unexpectedly|Client has encountered a connection error|not queryable|terminating connection|Timeout acquiring a connection|connect ECONNREFUSED|^timeout expired$|^Server selection timed out|^Topology is closed$/;

/** @param {unknown} err @returns {boolean} true when the store could not be reached, dropped the connection or cannot work now */
export function isUnavailable(err) {
  if (!(err instanceof Error)) return false;
  if (UNAVAILABLE_NAMES.has(err.name)) return true;
  if ('code' in err && typeof err.code === 'string' && UNAVAILABLE_CODES.has(err.code)) return true;
  if (err instanceof AggregateError && err.errors.some(isUnavailable)) return true;
  return UNAVAILABLE_MESSAGES.test(err.message);
}

/** @typedef {'statement' | 'lock' | 'deadlock' | 'idle_transaction' | 'pool' | 'connect'} TimeoutKind */

/** @type {Record<string, TimeoutKind>} by SQLSTATE */
const TIMEOUT_CODES = {
  57014: 'statement',
  '55P03': 'lock',
  '40P01': 'deadlock',
  '25P03': 'idle_transaction',
};

/** Which time limit ended the work, or null when none did. @param {unknown} err @returns {TimeoutKind | null} */
export function timeoutKind(err) {
  if (!(err instanceof Error)) return null;
  if ('code' in err && typeof err.code === 'string' && err.code in TIMEOUT_CODES)
    return TIMEOUT_CODES[err.code];
  // knex names its error; the pool underneath, which reports the same wait first, only words it.
  if (err.name === 'KnexTimeoutError' || err.message.startsWith('operation timed out')) return 'pool';
  return err.message === 'timeout expired' ? 'connect' : null;
}

/**
 * True when PostgreSQL answered but ended the statement because it waited or ran too long. The transaction is rolled
 * back, so the request may be sent again. Not an outage: a consumer counts it as a failed attempt.
 * @param {unknown} err
 */
export function isBusy(err) {
  const kind = timeoutKind(err);
  return kind === 'statement' || kind === 'lock' || kind === 'deadlock';
}

/** @param {unknown} err @returns {boolean} true for a PostgreSQL data exception (SQLSTATE class 22: bad date, overflow, cast) */
export function isDataException(err) {
  return (
    err instanceof Error && 'code' in err && typeof err.code === 'string' && /^22[0-9A-Z]{3}$/.test(err.code)
  );
}
