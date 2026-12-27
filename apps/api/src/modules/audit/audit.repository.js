// audit repository: chain heads and append-only events. Tenant chains are keyed by organization id; the
// platform chain (no tenant) uses the key 'platform'.

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./audit.chain.js').ChainFields & { prev_hash: Buffer | null, hash: Buffer | null }} EventRow */

/** Advances the chain head and returns the new sequence number and the previous hash (row-locked by UPDATE). @param {Tx} tx @param {string} chainKey @returns {Promise<{ last_seq: string, last_hash: Buffer | null } | undefined>} */
export async function advanceHead(tx, chainKey) {
  const [head] = await tx('audit_chain_heads')
    .where({ chain_key: chainKey })
    .increment('last_seq', 1)
    .returning(['last_seq', 'last_hash']);
  return head;
}

/** Appends the event and makes its hash the head's hash, in one statement; nothing is returned because the worker role may not read events. @param {Tx} tx @param {string} chainKey @param {Record<string, unknown> & { hash: Buffer }} row */
export async function appendEvent(tx, chainKey, row) {
  await tx
    .with('event', tx('audit_events').insert(row))
    .from('audit_chain_heads')
    .where({ chain_key: chainKey })
    .update({ last_hash: row.hash, updated_at: tx.fn.now() });
}

/** @param {Tx} tx @param {string} orgId */
export async function createHead(tx, orgId) {
  await tx('audit_chain_heads').insert({ chain_key: orgId, organization_id: orgId });
}

/** The head of a chain: a tenant's (key = organization id) or the platform's (key 'platform'). @param {Tx} tx @param {string} chainKey @returns {Promise<{ last_seq: string, last_hash: Buffer | null } | undefined>} */
export const head = (tx, chainKey) =>
  tx('audit_chain_heads').where({ chain_key: chainKey }).first('last_seq', 'last_hash');

/**
 * A part of a chain in sequence order: `limit` events after seq `after`, up to `through` (events after the head read are
 * ignored, so a commit in between never looks like a break). The platform chain is the events with no organization.
 * @param {Tx} tx @param {string} chainKey @param {{ after: string, through: string, limit: number }} part
 * @returns {Promise<EventRow[]>}
 */
export function chain(tx, chainKey, { after, through, limit }) {
  const q = tx('audit_events');
  if (chainKey === 'platform') q.whereNull('organization_id');
  else q.where({ organization_id: chainKey });
  return q.where('seq', '>', after).where('seq', '<=', through).orderBy('seq', 'asc').limit(limit);
}

/** @param {Tx} tx @param {string} orgId @param {{ entityType: string, entityId: string }} entity */
export const eventsFor = (tx, orgId, entity) =>
  tx('audit_events')
    .where({ organization_id: orgId, entity_type: entity.entityType, entity_id: entity.entityId })
    .orderBy('seq', 'asc')
    .select('id', 'seq', 'at', 'actor_type', 'actor_id', 'action', 'after', 'hash');
