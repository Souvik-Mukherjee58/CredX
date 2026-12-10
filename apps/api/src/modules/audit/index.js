// audit module (leaf): every module calls audit.record(tx, event) inside its own transaction (NFR-FIN-07, FR-AUD-01).
import { currentContext } from '../../platform/context.js';
import { uuidv7 } from '../../platform/ids.js';
import { eventHash, verifyEvents } from './audit.chain.js';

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
  const [head] = await tx('audit_chain_heads')
    .where({ chain_key: chainKey })
    .increment('last_seq', 1)
    .returning(['last_seq', 'last_hash']);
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
  const hash = eventHash(row, head.last_hash);
  await tx('audit_events').insert({
    ...row,
    before: jsonOrNull(row.before),
    after: jsonOrNull(row.after),
    ip: ctx.ip,
    user_agent: ctx.userAgent,
    prev_hash: head.last_hash,
    hash,
  });
  await tx('audit_chain_heads')
    .where({ chain_key: chainKey })
    .update({ last_hash: hash, updated_at: tx.fn.now() });
}

/** Creates the tenant's chain head at registration. @param {import('knex').Knex.Transaction} tx @param {string} orgId */
export async function createChain(tx, orgId) {
  await tx('audit_chain_heads').insert({ chain_key: orgId, organization_id: orgId });
}

/**
 * Recomputes the tenant's chain (FR-AUD-02).
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId
 */
export async function verifyChain(tx, orgId) {
  const events = await tx('audit_events').where({ organization_id: orgId }).orderBy('seq', 'asc');
  return verifyEvents(events);
}

/**
 * Events for one entity, oldest first (dossier, FR-AUD-03).
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} entityType @param {string} entityId
 */
export function eventsFor(tx, orgId, entityType, entityId) {
  return tx('audit_events')
    .where({ organization_id: orgId, entity_type: entityType, entity_id: entityId })
    .orderBy('seq', 'asc')
    .select('id', 'seq', 'at', 'actor_type', 'actor_id', 'action', 'after', 'hash');
}
