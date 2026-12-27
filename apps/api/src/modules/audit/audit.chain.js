// Canonical event hashing for the audit hash chain (FR-AUD-02). hash = SHA-256(prev_hash || canonical JSON).
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../platform/canonical-json.js';

export { canonicalJson };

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
 * One event has the expected sequence number, points at the previous hash, and hashes to its stored hash.
 * @param {ChainFields & { prev_hash: Buffer | null, hash: Buffer | null }} e @param {Buffer | null} prev @param {bigint} expectedSeq
 */
function linksTo(e, prev, expectedSeq) {
  const seqOk = BigInt(e.seq) === expectedSeq;
  const prevOk =
    (prev === null && e.prev_hash === null) ||
    (prev !== null && e.prev_hash !== null && prev.equals(e.prev_hash));
  return seqOk && prevOk && e.hash !== null && eventHash(e, prev).equals(e.hash);
}

/** The walk ended at the head's sequence number and hash. @param {{ last_seq: string, last_hash: Buffer | null }} head @param {bigint} lastSeq @param {Buffer | null} lastHash */
function endsAt(head, lastSeq, lastHash) {
  if (BigInt(head.last_seq) !== lastSeq) return false;
  if (head.last_hash === null || lastHash === null) return head.last_hash === lastHash;
  return lastHash.equals(head.last_hash);
}

/** The last event known to be right. @typedef {{ seq: bigint, hash: Buffer | null }} Link */
/** Before the first event. @type {Link} */
export const START = { seq: 0n, hash: null };

/**
 * Walks events in seq order, from the one after `after`, and reports the first break. With the chain head, the walk
 * must also end exactly at the head's sequence number and hash, so deleting the newest events is a break too; the first
 * missing seq is reported.
 * @param {(ChainFields & { prev_hash: Buffer | null, hash: Buffer | null })[]} events
 * @param {{ last_seq: string, last_hash: Buffer | null }} [head] @param {Link} [after]
 * @returns {{ valid: boolean, checked: number, brokenAtSeq: string | null }} `checked` counts from the first event
 */
export function verifyEvents(events, head, after = START) {
  let prev = after.hash;
  let expectedSeq = after.seq + 1n;
  for (const e of events) {
    if (!linksTo(e, prev, expectedSeq))
      return { valid: false, checked: Number(expectedSeq) - 1, brokenAtSeq: String(e.seq) };
    prev = e.hash;
    expectedSeq += 1n;
  }
  const checked = Number(expectedSeq) - 1;
  if (head && !endsAt(head, expectedSeq - 1n, prev))
    return { valid: false, checked, brokenAtSeq: String(expectedSeq) };
  return { valid: true, checked, brokenAtSeq: null };
}
