// underwriting repository: cases and their append-only decisions, organization_id first in every query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, application_id: string, product_id: string, status: import('@credx/contracts/responses').CaseStatusValue,
 *   recommendation: import('@credx/contracts/responses').RecommendationValue | null, score_id: string | null, assignee_id: string | null, maker_id: string | null,
 *   checker_id: string | null, outcome: import('@credx/contracts/responses').CaseOutcomeValue | null, amount_minor: string | null, currency: string | null,
 *   approval_limit_minor: string | null, conditions_met_by: string | null, conditions_met_at: Date | null,
 *   version: number, created_at: Date, updated_at: Date }} CaseRow
 */
/**
 * @typedef {{ organization_id: string, id: string, case_id: string, application_id: string, kind: import('@credx/contracts/responses').DecisionKindValue,
 *   decided_by: string, maker_id: string | null, reason_codes: string[], conditions: string[],
 *   justification: string | null, is_override: boolean, recommendation: import('@credx/contracts/responses').RecommendationValue | null, case_version: number,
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
export const lockCase = (tx, orgId, id) => cases(tx, orgId).where({ id }).forNoKeyUpdate().first();

/** @param {Tx} tx @param {string} orgId @param {string} applicationId @returns {Promise<CaseRow | undefined>} */
export const findCaseOfApplication = (tx, orgId, applicationId) =>
  cases(tx, orgId).where({ application_id: applicationId }).first();

/** @param {Tx} tx @param {string} orgId @param {string} applicationId @returns {Promise<CaseRow | undefined>} */
export const lockCaseOfApplication = (tx, orgId, applicationId) =>
  cases(tx, orgId).where({ application_id: applicationId }).forNoKeyUpdate().first();

/** Ids of the cases a member has claimed. @param {Tx} tx @param {string} orgId @param {string} userId @returns {Promise<string[]>} */
export async function claimedBy(tx, orgId, userId) {
  /** @type {{ id: string }[]} */
  const rows = await cases(tx, orgId).where({ status: 'CLAIMED', assignee_id: userId }).select('id');
  return rows.map((r) => r.id);
}

/** Everyone who referred the case to a checker, at any time. @param {Tx} tx @param {string} orgId @param {string} caseId @returns {Promise<string[]>} */
export async function makersOf(tx, orgId, caseId) {
  /** @type {{ decided_by: string }[]} */
  const rows = await tx('underwriting_decisions')
    .where({ organization_id: orgId, case_id: caseId, kind: 'REFER_TO_CHECKER' })
    .distinct('decided_by');
  return rows.map((r) => r.decided_by);
}

/**
 * Everyone who took part in an approval of each case: its makers, anyone who referred it and its checkers.
 * @param {Tx} tx @param {string} orgId @param {string[]} caseIds @returns {Promise<Map<string, string[]>>} by case id
 */
export async function approversOf(tx, orgId, caseIds) {
  /** @type {Map<string, string[]>} */
  const found = new Map(caseIds.map((id) => [id, []]));
  if (caseIds.length === 0) return found;
  /** @type {{ case_id: string, decided_by: string }[]} */
  const rows = await tx('underwriting_decisions')
    .where({ organization_id: orgId })
    .whereIn('case_id', caseIds)
    .whereIn('kind', ['APPROVE_WITH_CONDITIONS', 'REFER_TO_CHECKER', 'CHECKER_APPROVE'])
    .distinct('case_id', 'decided_by');
  for (const r of rows) found.get(r.case_id)?.push(r.decided_by);
  return found;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @param {Record<string, unknown>} changes @returns {Promise<CaseRow>} */
export async function updateCase(tx, orgId, id, changes) {
  const [saved] = await cases(tx, orgId).where({ id }).update(changes).returning('*');
  return saved;
}

/**
 * The queue, oldest first (FIFO), optionally by status and assignee. @param {Tx} tx @param {string} orgId
 * @param {import('../../platform/db.js').PageRequest & { status?: string[], assigneeId?: string }} page
 */
export function listCases(tx, orgId, page) {
  const q = cases(tx, orgId);
  if (page.status) q.whereIn('status', page.status);
  if (page.assigneeId) q.where({ assignee_id: page.assigneeId });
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
