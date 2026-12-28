// loan-applications repository: applications and their state history, organization_id first in every query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('../../platform/db.js').PageRequest} PageRequest */
/**
 * @typedef {{ organization_id: string, id: string, reference_no: string, borrower_id: string, product_id: string,
 *   amount_minor: string, currency: string, tenure_months: number, purpose: string, status: import('@credx/contracts/responses').ApplicationStatusValue, version: number,
 *   submitted_at: Date | null, decided_at: Date | null, created_by: string, created_at: Date, updated_at: Date }} ApplicationRow
 */
/**
 * @typedef {{ organization_id: string, id: string, application_id: string, from_status: import('@credx/contracts/responses').ApplicationStatusValue | null, to_status: import('@credx/contracts/responses').ApplicationStatusValue,
 *   action: import('@credx/contracts/responses').ApplicationEventValue, reason: string | null, actor_type: 'USER' | 'SYSTEM' | 'INTEGRATION', actor_id: string | null, request_id: string | null,
 *   application_version: number, at: Date }} HistoryRow
 */
/** @typedef {{ status?: string[], borrowerId?: string, productId?: string }} ApplicationFilter */

/** @param {ApplicationRow} r */
const createdAt = (r) => r.created_at;
/** @param {HistoryRow} r */
const historyAt = (r) => r.at;

/** @param {Tx} tx @param {string} orgId */
const apps = (tx, orgId) => tx('loan_applications').where({ organization_id: orgId });

/** The first row of an application's history: created, by the person who created it. */
const FIRST_HISTORY = `INSERT INTO application_state_history
  (organization_id, id, application_id, to_status, action, actor_type, actor_id, request_id, application_version)
  SELECT organization_id, ?::uuid, id, status, 'create', 'USER', created_by, ?::uuid, version FROM saved`;

/**
 * An application and the first row of its history, in one statement. Nothing is inserted when the reference number is
 * taken.
 * @param {Tx} tx @param {Record<string, unknown>} row @param {{ id: string, requestId: string | null }} history
 * @returns {Promise<ApplicationRow | undefined>}
 */
export function insert(tx, row, history) {
  const application = tx('loan_applications')
    .insert(row)
    .onConflict(['organization_id', 'reference_no'])
    .ignore()
    .returning('*');
  return tx
    .with('saved', application)
    .with('history', tx.raw(FIRST_HISTORY, [history.id, history.requestId]))
    .from('saved')
    .first('*');
}

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ApplicationRow | undefined>} */
export const find = (tx, orgId, id) => apps(tx, orgId).where({ id }).first();

/** @param {Tx} tx @param {string} orgId @param {string[]} ids @returns {Promise<Map<string, ApplicationRow>>} by id */
export async function findMany(tx, orgId, ids) {
  /** @type {ApplicationRow[]} */
  const rows = ids.length ? await apps(tx, orgId).whereIn('id', ids) : [];
  return new Map(rows.map((r) => [r.id, r]));
}

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ApplicationRow | undefined>} */
export const lock = (tx, orgId, id) => apps(tx, orgId).where({ id }).forNoKeyUpdate().first();

/** @param {Tx} tx @param {string} orgId @param {string} id @param {Record<string, unknown>} changes @returns {Promise<ApplicationRow>} */
export async function update(tx, orgId, id, changes) {
  const [saved] = await apps(tx, orgId).where({ id }).update(changes).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {PageRequest & ApplicationFilter} page */
export function list(tx, orgId, page) {
  const q = apps(tx, orgId);
  if (page.status) q.whereIn('status', page.status);
  if (page.borrowerId) q.where({ borrower_id: page.borrowerId });
  if (page.productId) q.where({ product_id: page.productId });
  return paginate(q, page, { table: 'loan_applications', timeOf: createdAt });
}

/** @param {Tx} tx @param {Record<string, unknown>} row */
export async function insertHistory(tx, row) {
  await tx('application_state_history').insert(row);
}

/** @param {Tx} tx @param {string} orgId @param {string} applicationId @param {{ limit: number, cursor?: string }} page */
export function history(tx, orgId, applicationId, page) {
  const q = tx('application_state_history').where({ organization_id: orgId, application_id: applicationId });
  return paginate(
    q,
    { ...page, sort: 'createdAt' },
    { table: 'application_state_history', timeColumn: 'at', timeOf: historyAt },
  );
}

/** @param {Tx} tx @param {string} orgId @param {string} borrowerId @param {readonly string[]} terminal */
export const openForBorrower = (tx, orgId, borrowerId, terminal) =>
  apps(tx, orgId).where({ borrower_id: borrowerId }).whereNotIn('status', terminal).first('id');

/** @param {Tx} tx @param {string} orgId @param {{ id: string, borrowerId: string }} ref @returns {Promise<boolean>} */
export async function belongsToBorrower(tx, orgId, ref) {
  return Boolean(await apps(tx, orgId).where({ id: ref.id, borrower_id: ref.borrowerId }).first('id'));
}

/** @param {Tx} tx @param {string} orgId @returns {Promise<Record<string, number>>} */
export async function countsByStatus(tx, orgId) {
  /** @type {{ status: string, n: string }[]} */
  const rows = await apps(tx, orgId).groupBy('status').select('status').count({ n: '*' });
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}
