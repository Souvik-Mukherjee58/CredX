// The case and decision shapes the API returns.
import { allowedCaseActions } from './underwriting.model.js';

/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */
/** @typedef {import('./underwriting.model.js').Actor} Actor */

/** @param {string | null} amountMinor @param {string | null} currency */
const money = (amountMinor, currency) =>
  typeof amountMinor === 'string' && typeof currency === 'string' ? { amountMinor, currency } : null;

/** @param {CaseRow} c @param {Actor} actor @param {string[]} [approvers] @returns {import('@credx/contracts/responses').UnderwritingCase} */
export const toCaseDto = (c, actor, approvers) => ({
  id: c.id,
  applicationId: c.application_id,
  productId: c.product_id,
  status: c.status,
  recommendation: c.recommendation,
  scoreId: c.score_id,
  amount: money(c.amount_minor, c.currency),
  approvalLimit: money(c.approval_limit_minor, c.currency),
  assigneeId: c.assignee_id,
  makerId: c.maker_id,
  checkerId: c.checker_id,
  outcome: c.outcome,
  conditionsMetBy: c.conditions_met_by,
  conditionsMetAt: c.conditions_met_at?.toISOString() ?? null,
  allowedActions: allowedCaseActions(c, actor, approvers),
  version: c.version,
  createdAt: c.created_at.toISOString(),
  updatedAt: c.updated_at.toISOString(),
});

/** @param {import('./underwriting.repository.js').DecisionRow} d @param {Map<string, string>} names @returns {import('@credx/contracts/responses').UnderwritingDecision} */
export const toDecisionDto = (d, names) => ({
  id: d.id,
  kind: d.kind,
  decidedBy: d.decided_by,
  decidedByName: names.get(d.decided_by) ?? null,
  makerId: d.maker_id,
  reasonCodes: d.reason_codes,
  conditions: d.conditions,
  justification: d.justification,
  isOverride: d.is_override,
  recommendation: d.recommendation,
  createdAt: d.created_at.toISOString(),
});
