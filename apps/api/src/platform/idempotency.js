// Idempotency-Key storage (08 API architecture "Idempotency and concurrency", NFR-FIN-03).
// - Scope (organization, key). A Redis lock `lock:idem:{orgId}:{key}` (30 s) marks a request in flight.
// - Postgres `idempotency_keys` is the source of truth. A service records its response with recordResponse()
//   INSIDE its business transaction, so a crash can never leave a change without its record, or the reverse.
// - Records expire after 24 hours; an expired record is replaced by the next request with that key.
import { createHash } from 'node:crypto';
import { AppError } from '@credx/contracts/errors';
import { canonicalJson } from './canonical-json.js';
import { currentContext } from './context.js';

export const LOCK_TTL_MS = 30_000;
export const RECORD_TTL_MS = 24 * 3600 * 1000;

/** @typedef {import('knex').Knex} Knex */
/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {{ request_hash: Buffer, response_status: number, response_body: unknown }} IdempotencyRecord */

/** SHA-256 of method, path, canonical body and the caller (keys are per user). @param {string} method @param {string} path @param {unknown} body @param {string} [userId] */
export function requestHash(method, path, body, userId) {
  return createHash('sha256')
    .update(
      `${method.toUpperCase()} ${path}\n${canonicalJson(body ?? null)}${userId ? `\nuser ${userId}` : ''}`,
    )
    .digest();
}

/**
 * The live (unexpired) record for a key. One round trip outside any transaction: the function sets the tenant and reads
 * with the caller's rights, so row-level security applies as it does everywhere else.
 * @param {Knex} db @param {string} orgId @param {string} key @param {Date} now @returns {Promise<IdempotencyRecord | undefined>}
 */
export async function findRecord(db, orgId, key, now) {
  const { rows } = await db.raw('SELECT * FROM credx_idempotency_record(?, ?, ?)', [orgId, key, now]);
  return rows[0];
}

/**
 * Records the response of the request in the current context, if it carried an Idempotency-Key. A no-op otherwise,
 * and after the first call. Must run inside the business transaction.
 * @param {Tx} tx @param {string} orgId @param {unknown} body
 */
export async function recordResponse(tx, orgId, body) {
  const pending = currentContext()?.idempotency;
  if (!pending || pending.stored) return;
  const now = new Date();
  const { rows } = await tx.raw(
    `INSERT INTO idempotency_keys (organization_id, key, request_hash, response_status, response_body, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (organization_id, key) DO UPDATE SET request_hash = EXCLUDED.request_hash,
       response_status = EXCLUDED.response_status, response_body = EXCLUDED.response_body,
       created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at
     WHERE idempotency_keys.expires_at <= EXCLUDED.created_at
     RETURNING key`,
    [
      orgId,
      pending.key,
      pending.hash,
      pending.status,
      JSON.stringify(body ?? null),
      now,
      new Date(now.getTime() + RECORD_TTL_MS),
    ],
  );
  // A live record appeared meanwhile (the in-flight lock expired): roll the business change back.
  if (rows.length !== 1)
    throw new AppError('CONFLICT', 'A request with this Idempotency-Key is already recorded.');
  pending.stored = true;
}
