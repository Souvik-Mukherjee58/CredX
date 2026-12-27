// loan-products repository: organization_id first in every query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, code: string, name: string, description: string | null,
 *   currency: string, min_amount_minor: string, max_amount_minor: string, min_tenure_months: number,
 *   max_tenure_months: number, min_annual_rate: string, max_annual_rate: string, processing_fee_rate: string,
 *   processing_fee_flat_minor: string, eligible_borrower_types: import('@credx/contracts/responses').BorrowerTypeValue[], maker_approval_limit_minor: string | null,
 *   status: import('@credx/contracts/responses').ProductStatusValue, created_by: string,
 *   created_at: Date, updated_at: Date, version: number }} ProductRow
 */

/** @param {ProductRow} r */
const createdAt = (r) => r.created_at;

/** @param {Tx} tx @param {Record<string, unknown>} row @returns {Promise<ProductRow>} */
export async function insert(tx, row) {
  const [saved] = await tx('loan_products').insert(row).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ProductRow | undefined>} */
export const find = (tx, orgId, id) => tx('loan_products').where({ organization_id: orgId, id }).first();

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ProductRow | undefined>} */
export const lock = (tx, orgId, id) =>
  tx('loan_products').where({ organization_id: orgId, id }).forNoKeyUpdate().first();

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ProductRow | undefined>} */
export const share = (tx, orgId, id) =>
  tx('loan_products').where({ organization_id: orgId, id }).forShare().first();

/** @param {Tx} tx @param {string} orgId @param {string} id @param {Record<string, unknown>} cols @returns {Promise<ProductRow>} */
export async function update(tx, orgId, id, cols) {
  const [saved] = await tx('loan_products').where({ organization_id: orgId, id }).update(cols).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {import('../../platform/db.js').PageRequest & { status?: string }} page */
export function list(tx, orgId, page) {
  const q = tx('loan_products').where({ organization_id: orgId });
  if (page.status) q.where({ status: page.status });
  return paginate(q, page, { table: 'loan_products', timeOf: createdAt });
}

/** Whether the organization has any loan product. @param {Tx} tx @param {string} orgId */
export const hasAny = async (tx, orgId) =>
  (await tx('loan_products').where({ organization_id: orgId }).first('id')) !== undefined;
