// audit service (leaf): every module calls audit.record(tx, event) inside its own transaction (NFR-FIN-07, FR-AUD-01).
import { currentContext } from '../../platform/context.js';
import { uuidv7 } from '../../platform/ids.js';
import { eventHash, verifyEvents, START } from './audit.chain.js';
import * as repo from './audit.repository.js';
import { timed } from '../../platform/timings.js';

/** Timing name: how long advancing the chain head takes, including the wait for its row lock. */
export const AUDIT_HEAD_TIMING = 'audit_chain_head';
/** Occurrence name: a check found a broken chain. */
export const AUDIT_CHECK_FAILED = 'audit_check_failed';

/**
 * @typedef {{ orgId: string | null, actorType?: 'USER' | 'SYSTEM' | 'INTEGRATION' | 'ANONYMOUS', actorId?: string | null,
 *   action: string, entityType: string, entityId?: string | null, before?: unknown, after?: unknown }} AuditEvent
 */

/** Request fields from the context, with nulls where there is none. */
function contextFields() {
  const ctx = currentContext();
  return {
    familyId: ctx?.familyId ?? null,
    requestId: ctx?.requestId ?? null,
    ip: ctx?.ip ?? null,
    userAgent: ctx?.userAgent ?? null,
  };
}

/** @param {AuditEvent} event */
function eventFields(event) {
  return {
    actor_type: event.actorType ?? (event.actorId ? 'USER' : 'SYSTEM'),
    actor_id: event.actorId ?? null,
    entity_id: event.entityId ?? null,
    before: event.before ?? null,
    after: event.after ?? null,
  };
}

/** @param {unknown} v */
const jsonOrNull = (v) => (v === null ? null : JSON.stringify(v));

/**
 * Appends one event to the tenant's chain (or the platform chain when orgId is null). The chain-head row lock
 * serializes writers per tenant, so seq has no gaps or duplicates.
 * @param {import('knex').Knex.Transaction} tx
 * @param {AuditEvent} event
 */
export async function record(tx, event) {
  const ctx = contextFields();
  const chainKey = event.orgId ?? 'platform';
  const head = await timed(AUDIT_HEAD_TIMING, () => repo.advanceHead(tx, chainKey));
  if (!head) throw new Error('audit chain head missing');
  const row = {
    id: uuidv7(),
    organization_id: event.orgId,
    seq: head.last_seq,
    at: new Date(),
    ...eventFields(event),
    session_family_id: ctx.familyId,
    action: event.action,
    entity_type: event.entityType,
    request_id: ctx.requestId,
  };
  await repo.appendEvent(tx, chainKey, {
    ...row,
    before: jsonOrNull(row.before),
    after: jsonOrNull(row.after),
    ip: ctx.ip,
    user_agent: ctx.userAgent,
    prev_hash: head.last_hash,
    hash: eventHash(row, head.last_hash),
  });
}

/** Creates the tenant's chain head at registration. @param {import('knex').Knex.Transaction} tx @param {string} orgId */
export async function createChain(tx, orgId) {
  await repo.createHead(tx, orgId);
}

/**
 * Recomputes the tenant's chain (FR-AUD-02).
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId
 */
export async function verifyChain(tx, orgId) {
  return verifyKey(tx, orgId);
}

/** The platform chain (events with no tenant, FR-AUD-02). @param {import('knex').Knex.Transaction} tx */
export function verifyPlatformChain(tx) {
  return verifyKey(tx, 'platform');
}

/** Few enough events to hash at once: the process answers other requests between two parts. */
const VERIFY_PART = 1000;

/** @param {import('knex').Knex.Transaction} tx @param {string} chainKey */
async function verifyKey(tx, chainKey) {
  const h = await repo.head(tx, chainKey);
  if (!h) return { valid: false, checked: 0, brokenAtSeq: '1' };
  for (let after = START; ;) {
    const events = await repo.chain(tx, chainKey, {
      after: String(after.seq),
      through: h.last_seq,
      limit: VERIFY_PART,
    });
    const isLast = events.length < VERIFY_PART;
    const result = verifyEvents(events, isLast ? h : undefined, after);
    if (isLast || !result.valid) return result;
    after = { seq: BigInt(result.checked), hash: events[events.length - 1].hash };
  }
}

/**
 * Events for one entity, oldest first (dossier, FR-AUD-03).
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} entityType @param {string} entityId
 */
export function eventsFor(tx, orgId, entityType, entityId) {
  return repo.eventsFor(tx, orgId, { entityType, entityId });
}
