// organizations repository: the tenant row. Every query names the tenant id first (orgId-first rule).

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */
/**
 * @typedef {{ id: string, name: string, legal_name: string | null, slug: string,
 *   registration_identifiers: Record<string, string> | null, currency: string, time_zone: string, status: string,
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

/** @param {Q} q @param {string} slug @returns {Promise<OrganizationRow | undefined>} */
export const findBySlug = (q, slug) => q('organizations').where({ slug }).first();

/** @param {Q} q @param {string} orgId @returns {Promise<OrganizationRow | undefined>} */
export const lockById = (q, orgId) => q('organizations').where({ id: orgId }).forUpdate().first();

/** @param {Q} q @param {string} orgId @param {SettingsColumns & { version: number }} cols @returns {Promise<OrganizationRow>} */
export async function updateSettings(q, orgId, cols) {
  const [row] = await q('organizations').where({ id: orgId }).update(cols).returning('*');
  return row;
}

/** @param {import('knex').Knex.Transaction} tx @param {string} orgId */
export async function lockFinancialSettings(tx, orgId) {
  await tx('organizations')
    .where({ id: orgId })
    .whereNull('financial_settings_locked_at')
    .update({ financial_settings_locked_at: tx.fn.now() });
}

/**
 * Organizations whose data key is wrapped with another master key: platform-wide, or only `orgIds` (a canary run).
 * @param {Q} q @param {string} keyId @param {string[]} [orgIds]
 */
export function wrappedWithOtherKey(q, keyId, orgIds) {
  const query = q('organizations').whereNot({ dek_key_id: keyId });
  if (orgIds) query.whereIn('id', orgIds);
  return query.orderBy('id').select('id', 'dek_wrapped', 'dek_key_id');
}

/** @param {Q} q @param {string} orgId @param {{ wrapped: Buffer, keyId: string }} key */
export async function replaceDataKeyWrap(q, orgId, key) {
  await q('organizations').where({ id: orgId }).update({ dek_wrapped: key.wrapped, dek_key_id: key.keyId });
}
