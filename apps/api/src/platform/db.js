// PostgreSQL through knex (ADR-0012, no ORM). Every tenant query runs inside inTenantTx, which opens a transaction
// and sets app.org_id for row-level security (SDE-2), so a forgotten filter cannot cross tenants.
import knex from 'knex';
import pg from 'pg';
import { AppError } from '@credx/contracts/errors';
import { requireOrgId } from './context.js';

// BIGINT (money) and NUMERIC (rates, ratios) stay strings; they become BigInt only through contracts helpers.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => v);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => v);
// DATE stays a YYYY-MM-DD business date, never a Date in the server's zone (NFR-FIN-06).
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

/** @typedef {import('knex').Knex} Knex */
/** @typedef {import('knex').Knex.Transaction} Tx */

/** @param {string} url @param {number} [max] @returns {Knex} */
export function createDb(url, max = 10) {
  return knex({ client: 'pg', connection: url, pool: { min: 0, max } });
}

/**
 * @template T
 * @param {Knex} db
 * @param {(tx: Tx, orgId: string) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function inTenantTx(db, fn) {
  const orgId = requireOrgId();
  return db.transaction(async (tx) => {
    await tx.raw("select set_config('app.org_id', ?, true)", [orgId]);
    return fn(tx, orgId);
  });
}

/**
 * Same as inTenantTx for an explicitly given tenant (registration, login, jobs that restore a context).
 * @template T
 * @param {Knex} db @param {string} orgId @param {(tx: Tx) => Promise<T>} fn @returns {Promise<T>}
 */
export async function inOrgTx(db, orgId, fn) {
  return db.transaction(async (tx) => {
    await tx.raw("select set_config('app.org_id', ?, true)", [orgId]);
    return fn(tx);
  });
}

/** @param {unknown} err @param {string} constraint */
export function isUniqueViolation(err, constraint) {
  const e = /** @type {{ code?: string, constraint?: string }} */ (err);
  return e?.code === '23505' && (!constraint || e.constraint === constraint);
}

// Cursor pagination on (created_at, id) (08 Pagination).
/** @param {Date} createdAt @param {string} id @param {string} sort */
export function encodeCursor(createdAt, id, sort) {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id, sort])).toString('base64url');
}

/** @param {string | undefined} cursor @param {string} sort @returns {{ createdAt: string, id: string } | null} */
export function decodeCursor(cursor, sort) {
  if (!cursor) return null;
  try {
    const [createdAt, id, s] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (s !== sort || Number.isNaN(Date.parse(createdAt)) || typeof id !== 'string') throw new Error('bad');
    return { createdAt, id };
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Malformed cursor.', [
      { path: 'cursor', message: 'Malformed cursor.' },
    ]);
  }
}

/**
 * Applies keyset pagination to a query on `table` and returns one page plus the next cursor.
 * @template {Record<string, any>} R
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {{ table: string, limit: number, cursor?: string, sort: string, timeColumn?: string }} page
 * @returns {Promise<{ rows: R[], nextCursor: string | null }>}
 */
export async function paginate(query, { table, limit, cursor, sort, timeColumn = 'created_at' }) {
  const desc = sort.startsWith('-');
  const after = decodeCursor(cursor, sort);
  if (after) {
    query.whereRaw(`(${table}.${timeColumn}, ${table}.id) ${desc ? '<' : '>'} (?, ?)`, [
      after.createdAt,
      after.id,
    ]);
  }
  const dir = desc ? 'desc' : 'asc';
  const rows = /** @type {R[]} */ (
    await query
      .orderBy([
        { column: `${table}.${timeColumn}`, order: dir },
        { column: `${table}.id`, order: dir },
      ])
      .limit(limit + 1)
  );
  const more = rows.length > limit;
  const pageRows = more ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return { rows: pageRows, nextCursor: more && last ? encodeCursor(last[timeColumn], last.id, sort) : null };
}
