// underwriting repository: cases and their append-only decisions, organization_id first in every query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, application_id: string, product_id: string, status: string,
 *   recommendation: string | null, score_id: string | null, assignee_id: string | null, maker_id: string | null,
 *   checker_id: string | null, outcome: string | null, version: number, created_at: Date, updated_at: Date }} CaseRow
 */
/**
 * @typedef {{ organization_id: string, id: string, case_id: string, application_id: string, kind: string,
 *   decided_by: string, maker_id: string | null, reason_codes: string[], conditions: string[],
 *   justification: string | null, is_override: boolean, recommendation: string | null, case_version: number,
 *   created_at: Date }} DecisionRow
 */

/** @param {Tx} tx @param {string} orgId */
const cases = (tx, orgId) => tx('underwriting_cases').where({ organization_id: orgId });

/**
 * Inserts the application's case unless it already has one (one case per application, whoever comes first: the
 * submission consumer or the assessment). @param {Tx} tx @param {Record<string, unknown>} row @returns {Promise<boolean>} inserted
 */
export async function insertCase(tx, row) {
  const inserted = await tx('underwriting_cases')
    .insert(row)
    .onConflict(['organization_id', 'application_id'])
    .ignore()
    .returning('id');
  return inserted.length === 1;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<CaseRow | undefined>} */
export const findCase = (tx, orgId, id) => cases(tx, orgId).where({ id }).first();

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<CaseRow | undefined>} */
export const lockCase = (tx, orgId, id) => cases(tx, orgId).where({ id }).forUpdate().first();

/** @param {Tx} tx @param {string} orgId @param {string} applicationId @returns {Promise<CaseRow | undefined>} */
export const lockCaseOfApplication = (tx, orgId, applicationId) =>
  cases(tx, orgId).where({ application_id: applicationId }).forUpdate().first();

/** @param {Tx} tx @param {string} orgId @param {string} id @param {Record<string, unknown>} changes @returns {Promise<CaseRow>} */
export async function updateCase(tx, orgId, id, changes) {
  const [saved] = await cases(tx, orgId).where({ id }).update(changes).returning('*');
  return saved;
}

/**
 * The queue, oldest first (FIFO), optionally by status. @param {Tx} tx @param {string} orgId
 * @param {import('../../platform/db.js').PageRequest & { status?: string[] }} page
 */
export function listCases(tx, orgId, page) {
  const q = cases(tx, orgId);
  if (page.status) q.whereIn('status', page.status);
  return paginate(q, page, {
    table: 'underwriting_cases',
    timeOf: (/** @type {CaseRow} */ r) => r.created_at,
  });
}

/** @param {Tx} tx @param {Record<string, unknown>} row */
export async function insertDecision(tx, row) {
  await tx('underwriting_decisions').insert(row);
}

/** @param {Tx} tx @param {string} orgId @param {string} caseId @returns {Promise<DecisionRow[]>} */
export const decisionsOf = (tx, orgId, caseId) =>
  tx('underwriting_decisions')
    .where({ organization_id: orgId, case_id: caseId })
    .orderBy([{ column: 'created_at' }, { column: 'id' }])
    .limit(100);
