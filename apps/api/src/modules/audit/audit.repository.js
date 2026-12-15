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

/** @param {Tx} tx @param {string} chainKey @param {Buffer} hash */
export async function setHeadHash(tx, chainKey, hash) {
  await tx('audit_chain_heads')
    .where({ chain_key: chainKey })
    .update({ last_hash: hash, updated_at: tx.fn.now() });
}

/** @param {Tx} tx @param {Record<string, unknown>} row */
export async function insertEvent(tx, row) {
  await tx('audit_events').insert(row);
}

/** @param {Tx} tx @param {string} orgId */
export async function createHead(tx, orgId) {
  await tx('audit_chain_heads').insert({ chain_key: orgId, organization_id: orgId });
}

/** The tenant's whole chain in sequence order. @param {Tx} tx @param {string} orgId @returns {Promise<EventRow[]>} */
export const chain = (tx, orgId) =>
  tx('audit_events').where({ organization_id: orgId }).orderBy('seq', 'asc');

/** @param {Tx} tx @param {string} orgId @param {{ entityType: string, entityId: string }} entity */
export const eventsFor = (tx, orgId, entity) =>
  tx('audit_events')
    .where({ organization_id: orgId, entity_type: entity.entityType, entity_id: entity.entityId })
    .orderBy('seq', 'asc')
    .select('id', 'seq', 'at', 'actor_type', 'actor_id', 'action', 'after', 'hash');
