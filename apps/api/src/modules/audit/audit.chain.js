// Canonical event hashing for the audit hash chain (FR-AUD-02). hash = SHA-256(prev_hash || canonical JSON).
import { createHash } from 'node:crypto';

/** @param {unknown} value @returns {string} JSON with object keys sorted at every level */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/**
 * @typedef {{ id: string, organization_id: string | null, seq: string | number, at: Date, actor_type: string,
 *   actor_id: string | null, session_family_id: string | null, action: string, entity_type: string,
 *   entity_id: string | null, before: unknown, after: unknown, request_id: string | null }} ChainFields
 */

/** @param {ChainFields} e @param {Buffer | null} prevHash @returns {Buffer} */
export function eventHash(e, prevHash) {
  const body = canonicalJson({
    id: e.id,
    organizationId: e.organization_id,
    seq: String(e.seq),
    at: new Date(e.at).toISOString(),
    actorType: e.actor_type,
    actorId: e.actor_id,
    sessionFamilyId: e.session_family_id,
    action: e.action,
    entityType: e.entity_type,
    entityId: e.entity_id,
    before: e.before ?? null,
    after: e.after ?? null,
    requestId: e.request_id,
  });
  return createHash('sha256')
    .update(prevHash ?? Buffer.alloc(0))
    .update(body, 'utf8')
    .digest();
}

/**
 * Walks events in seq order and reports the first break.
 * @param {(ChainFields & { prev_hash: Buffer | null, hash: Buffer | null })[]} events
 * @returns {{ valid: boolean, checked: number, brokenAtSeq: string | null }}
 */
export function verifyEvents(events) {
  /** @type {Buffer | null} */
  let prev = null;
  let expectedSeq = 1n;
  for (const e of events) {
    const seqOk = BigInt(e.seq) === expectedSeq;
    const prevOk =
      (prev === null && e.prev_hash === null) ||
      (prev !== null && e.prev_hash !== null && prev.equals(e.prev_hash));
    const hashOk = e.hash !== null && eventHash(e, prev).equals(e.hash);
    if (!seqOk || !prevOk || !hashOk)
      return { valid: false, checked: Number(expectedSeq) - 1, brokenAtSeq: String(e.seq) };
    prev = e.hash;
    expectedSeq += 1n;
  }
  return { valid: true, checked: events.length, brokenAtSeq: null };
}
