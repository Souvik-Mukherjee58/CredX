// documents repository: document rows, organization_id first in every query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, borrower_id: string, application_id: string | null, type: import('@credx/contracts/responses').DocumentTypeValue,
 *   status: import('@credx/contracts/responses').DocumentStatusValue, content_type: string, original_filename: string, sha256: string, size_bytes: string,
 *   page_count: number | null, storage_ref: string, failure_reason: import('@credx/contracts/responses').DocumentFailureValue | null, uploaded_by: string,
 *   created_at: Date, updated_at: Date, version: number }} DocumentRow
 */

/** @param {DocumentRow} r */
const createdAt = (r) => r.created_at;

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<DocumentRow | undefined>} */
export const find = (tx, orgId, id) => tx('documents').where({ organization_id: orgId, id }).first();

/** @param {Tx} tx @param {string} orgId @param {{ borrowerId: string, sha256: string }} key */
export const findBySha = (tx, orgId, key) =>
  tx('documents')
    .where({ organization_id: orgId, borrower_id: key.borrowerId, sha256: key.sha256 })
    .first('id');

/** @param {Tx} tx @param {Record<string, unknown>} row @returns {Promise<DocumentRow>} */
export async function insert(tx, row) {
  const [saved] = await tx('documents').insert(row).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {string} borrowerId @param {import('../../platform/db.js').PageRequest} page */
export function listForBorrower(tx, orgId, borrowerId, page) {
  const q = tx('documents').where({ organization_id: orgId, borrower_id: borrowerId });
  return paginate(q, page, { table: 'documents', timeOf: createdAt });
}
