// borrowers repository: every query is scoped by organization_id first; soft-deleted rows are invisible.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, type: import('@credx/contracts/responses').BorrowerTypeValue, full_name: string, full_name_normalized: string,
 *   date_of_birth: string, pan_enc: Buffer, pan_bidx: Buffer, pan_last4: string, phone_enc: Buffer | null,
 *   phone_bidx: Buffer | null, phone_last4: string | null, enc_key_id: string, employment_type: import('@credx/contracts/responses').EmploymentTypeValue,
 *   declared_monthly_income_minor: string | null, currency: string, status: import('@credx/contracts/responses').BorrowerStatusValue, deleted_at: Date | null,
 *   created_by: string, created_at: Date, updated_at: Date, version: number }} BorrowerRow
 */

/** @param {BorrowerRow} r */
const createdAt = (r) => r.created_at;

/** @param {Tx} tx @param {string} orgId */
const active = (tx, orgId) => tx('borrowers').where({ organization_id: orgId }).whereNull('deleted_at');

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<BorrowerRow | undefined>} */
export const findActive = (tx, orgId, id) => active(tx, orgId).where({ id }).first();

/** The active borrower, who cannot be deleted before this transaction ends. @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<BorrowerRow | undefined>} */
export const holdActive = (tx, orgId, id) => active(tx, orgId).where({ id }).forShare().first();

/** For a change. NO KEY, as every row a foreign key leads to: see organizations.repository.js, lockById. @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<BorrowerRow | undefined>} */
export const lockActive = (tx, orgId, id) => active(tx, orgId).where({ id }).forNoKeyUpdate().first();

/** @param {Tx} tx @param {Record<string, unknown>} row @returns {Promise<BorrowerRow>} */
export async function insert(tx, row) {
  const [saved] = await tx('borrowers').insert(row).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @param {Record<string, unknown>} changes @returns {Promise<BorrowerRow>} */
export async function update(tx, orgId, id, changes) {
  const [saved] = await tx('borrowers').where({ organization_id: orgId, id }).update(changes).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @param {number} version */
export async function softDelete(tx, orgId, id, version) {
  await tx('borrowers')
    .where({ organization_id: orgId, id })
    .update({ status: 'DELETED', deleted_at: tx.fn.now(), version });
}

/** @param {Tx} tx @param {string} orgId @param {import('../../platform/db.js').PageRequest & { prefix?: string }} page */
export function list(tx, orgId, page) {
  const q = active(tx, orgId);
  if (page.prefix) q.where('full_name_normalized', 'like', `${page.prefix.replace(/[\\%_]/g, '\\$&')}%`);
  return paginate(q, page, { table: 'borrowers', timeOf: createdAt });
}

/** Exact match on a blind index column. @param {Tx} tx @param {string} orgId @param {{ column: 'pan_bidx' | 'phone_bidx', value: Buffer }} match @returns {Promise<BorrowerRow[]>} */
export const findByBlindIndex = (tx, orgId, match) =>
  active(tx, orgId)
    .where({ [match.column]: match.value })
    .limit(25);

/** @param {Tx} tx @param {string} orgId @returns {Promise<number>} */
export async function countActive(tx, orgId) {
  const row = await active(tx, orgId).count({ n: '*' }).first();
  return Number(row?.n ?? 0);
}

/** Whether the organization has any borrower, deleted ones included. @param {Tx} tx @param {string} orgId */
export const hasAny = async (tx, orgId) =>
  (await tx('borrowers').where({ organization_id: orgId }).first('id')) !== undefined;
