// organizations repository: the tenant row. Every query names the tenant id first (orgId-first rule).

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */
/**
 * @typedef {{ id: string, name: string, legal_name: string | null, slug: string,
 *   registration_identifiers: Record<string, string> | null, currency: string, time_zone: string, status: import('@credx/contracts/responses').OrganizationStatusValue,
 *   financial_settings_locked_at: Date | null, dek_wrapped: Buffer, dek_key_id: string, version: number,
 *   created_at: Date, updated_at: Date }} OrganizationRow
 */
/** @typedef {{ name: string, legal_name: string | null, registration_identifiers: string, currency: string, time_zone: string }} SettingsColumns */

/** @param {Q} q @param {Record<string, unknown>} row @returns {Promise<OrganizationRow>} */
export async function insert(q, row) {
  const [saved] = await q('organizations').insert(row).returning('*');
  return saved;
}

/** @param {Q} q @param {string} orgId @returns {Promise<OrganizationRow | undefined>} */
export const findById = (q, orgId) => q('organizations').where({ id: orgId }).first();

/** The tenant row, whose settings cannot change before the transaction ends. @param {Q} q @param {string} orgId @returns {Promise<OrganizationRow | undefined>} */
export const holdById = (q, orgId) => q('organizations').where({ id: orgId }).forShare().first();

/**
 * The tenant row, for a change of it. Not FOR UPDATE: the foreign key of every audit event share-locks this row's key,
 * and the writer of one may hold the audit chain this transaction needs next. The same holds for every other row a
 * foreign key leads to; no such row is deleted, and its key never changes.
 * @param {Q} q @param {string} orgId @returns {Promise<OrganizationRow | undefined>}
 */
export const lockById = (q, orgId) => q('organizations').where({ id: orgId }).forNoKeyUpdate().first();

/** @param {Q} q @param {string} orgId @param {SettingsColumns & { version: number }} cols @returns {Promise<OrganizationRow>} */
export async function updateSettings(q, orgId, cols) {
  const [row] = await q('organizations').where({ id: orgId }).update(cols).returning('*');
  return row;
}

/** Whether this transaction locked them: false when they were locked before. @param {import('knex').Knex.Transaction} tx @param {string} orgId @returns {Promise<boolean>} */
export async function lockFinancialSettings(tx, orgId) {
  const changed = await tx('organizations')
    .where({ id: orgId })
    .whereNull('financial_settings_locked_at')
    .update({ financial_settings_locked_at: tx.fn.now() });
  return changed > 0;
}

/**
 * Organizations whose data key is wrapped with another master key: platform-wide (platform function), or only `orgIds`
 * (a canary run). Ids and key ids only; each wrapped key is read inside its own tenant.
 * @param {Q} q @param {string} keyId @param {string[]} [orgIds] @returns {Promise<{ id: string, dek_key_id: string }[]>}
 */
export async function wrappedWithOtherKey(q, keyId, orgIds) {
  const { rows } = await q.raw('SELECT id, dek_key_id FROM credx_orgs_with_other_key(?)', [keyId]);
  return orgIds ? rows.filter((/** @type {{ id: string }} */ r) => orgIds.includes(r.id)) : rows;
}

/** @param {Q} q @param {string} orgId @param {{ wrapped: Buffer, keyId: string }} key */
export async function replaceDataKeyWrap(q, orgId, key) {
  await q('organizations').where({ id: orgId }).update({ dek_wrapped: key.wrapped, dek_key_id: key.keyId });
}
