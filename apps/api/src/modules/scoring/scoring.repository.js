// scoring repository: credit_scores (append-only: SELECT and INSERT only), organization_id first in every tenant query.
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex} Knex */
/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ organization_id: string, id: string, application_id: string, model_name: string | null,
 *   model_version: string | null, feature_version: string | null, pd: string | null, score: string | null,
 *   recommendation: import('@credx/contracts/responses').RecommendationValue, flags: import('@credx/contracts/responses').ScoreFlagValue[], reasons: { code: string, text: string }[], bins: number[],
 *   shadow: unknown, latency_ms: number, created_by: string, created_at: Date }} ScoreRow
 */

/** @param {ScoreRow} r */
const createdAt = (r) => r.created_at;

/** @param {Tx} tx @param {Record<string, unknown>} row @returns {Promise<ScoreRow>} */
export async function insert(tx, row) {
  const [saved] = await tx('credit_scores').insert(row).returning('*');
  return saved;
}

/** @param {Tx} tx @param {string} orgId @param {string} id @returns {Promise<ScoreRow | undefined>} */
export const find = (tx, orgId, id) => tx('credit_scores').where({ organization_id: orgId, id }).first();

/** @param {Tx} tx @param {string} orgId @param {string} applicationId @param {{ limit: number, cursor?: string }} page */
export function list(tx, orgId, applicationId, page) {
  const q = tx('credit_scores').where({ organization_id: orgId, application_id: applicationId });
  return paginate(q, { ...page, sort: '-createdAt' }, { table: 'credit_scores', timeOf: createdAt });
}

/**
 * Bin indexes of the tenant's most recent scores by one model version, as the served model or in shadow.
 * @param {Tx} tx @param {string} orgId @param {{ version: string, shadow: boolean, limit: number }} q
 * @returns {Promise<number[][]>}
 */
export async function recentBins(tx, orgId, { version, shadow, limit }) {
  const base = tx('credit_scores').where({ organization_id: orgId });
  return binsOf(base, { version, shadow, limit });
}

/**
 * The same over every tenant, for the platform drift gauge (platform function; aggregate only: no tenant appears in
 * its labels). @param {Knex} db @param {{ version: string, shadow: boolean, limit: number }} q @returns {Promise<number[][]>}
 */
export async function recentBinsAllTenants(db, { version, shadow, limit }) {
  const { rows } = await db.raw('SELECT bins FROM credx_recent_score_bins(?, ?, ?) AS bins', [
    version,
    shadow,
    limit,
  ]);
  return rows.map((/** @type {{ bins: number[] }} */ r) => r.bins);
}

/** @param {import('knex').Knex.QueryBuilder} base @param {{ version: string, shadow: boolean, limit: number }} q */
async function binsOf(base, { version, shadow, limit }) {
  if (shadow) {
    const rows = await base
      .where({ shadow_version: version })
      .select('shadow')
      .orderBy('created_at', 'desc')
      .limit(limit);
    return rows.map((/** @type {{ shadow: { bins: number[] } }} */ r) => r.shadow.bins);
  }
  const rows = await base
    .where({ model_version: version })
    .select('bins')
    .orderBy('created_at', 'desc')
    .limit(limit);
  return rows.map((/** @type {{ bins: number[] }} */ r) => r.bins);
}
