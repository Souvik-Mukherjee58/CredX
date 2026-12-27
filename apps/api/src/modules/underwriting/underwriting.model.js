// Pure underwriting rules (FR-UW-02 to FR-UW-05): which actions a case allows for a user, the checks before each action,
// overrides, and the case shape returned by the API. No I/O.
import { AppError, businessRule, validation } from '@credx/contracts/errors';
import { assertVersion } from '../../platform/concurrency.js';

/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */
/** @typedef {{ userId: string, permissions: string[] }} Actor */
/** @typedef {import('@credx/contracts/responses').CaseActionValue} CaseAction */
/** @typedef {'APPROVE' | 'APPROVE_WITH_CONDITIONS' | 'REJECT' | 'REFER_TO_CHECKER'} MakerDecision */

/** Case statuses that still need work; a case in any other status is finished. */
export const OPEN = Object.freeze(['NEW', 'QUEUED', 'CLAIMED', 'PENDING_APPROVAL']);

/**
 * Each maker decision: the state-machine action it applies to the application, and the case outcome (none for a
 * referral, which waits for a checker). @type {Readonly<Record<MakerDecision, { action: string, outcome: string | null }>>}
 */
export const DECISIONS = Object.freeze({
  APPROVE: { action: 'approve', outcome: 'APPROVED' },
  APPROVE_WITH_CONDITIONS: { action: 'approve_with_conditions', outcome: 'CONDITIONALLY_APPROVED' },
  REJECT: { action: 'reject', outcome: 'REJECTED' },
  REFER_TO_CHECKER: { action: 'refer_to_checker', outcome: null },
});

/** @type {readonly CaseAction[]} */
export const MAKER_ACTIONS = Object.freeze([
  'approve',
  'approve_with_conditions',
  'reject',
  'refer_to_checker',
]);

/**
 * A decision against the recommendation (FR-UW-05): approving what the model declines, or rejecting what it
 * approves. A REFER recommendation (no model, or a policy-only result) is never overridden: a human decides.
 * @param {MakerDecision} decision @param {string | null} recommendation
 */
export function isOverride(decision, recommendation) {
  if (recommendation === 'DECLINE') return decision === 'APPROVE' || decision === 'APPROVE_WITH_CONDITIONS';
  if (recommendation === 'APPROVE') return decision === 'REJECT';
  return false;
}

/**
 * Above the maker approval limit copied to the case (task 3); a case without a copied limit has none. Amounts are
 * integer minor units compared as BigInt, never as floats. @param {CaseRow} c
 */
export const aboveLimit = (c) =>
  typeof c.approval_limit_minor === 'string' &&
  BigInt(c.amount_minor ?? '0') > BigInt(c.approval_limit_minor);

/** A maker may approve alone: the case was not returned by a checker and is within the limit. @param {CaseRow} c */
const makerMayApprove = (c) => !c.maker_id && !aboveLimit(c);

/**
 * Whether the caller may confirm the conditions of a conditionally approved case (task 4): with underwriting:decide,
 * once; above the limit copied to the case, only someone who took no part in the approval.
 * @param {CaseRow} c @param {Actor} actor @param {(string | null)[]} participants
 */
function mayConfirmConditions(c, actor, participants) {
  if (c.outcome !== 'CONDITIONALLY_APPROVED' || c.conditions_met_by) return false;
  if (!actor.permissions.includes('underwriting:decide')) return false;
  return !aboveLimit(c) || !participants.includes(actor.userId);
}

/** A decided case: conditions met, for whoever may confirm them. @param {CaseRow} c @param {Actor} actor @param {(string | null)[] | undefined} participants @returns {CaseAction[]} */
const decidedActions = (c, actor, participants) =>
  mayConfirmConditions(c, actor, participants ?? [c.assignee_id, c.maker_id, c.checker_id])
    ? ['conditions_met']
    : [];

/** @param {boolean} allowed @param {CaseAction} action @returns {CaseAction[]} */
const when = (allowed, action) => (allowed ? [action] : []);

/** A claimed case: the maker decisions for its assignee, assign for a holder of underwriting:assign. @param {CaseRow} c @param {Actor} actor @returns {CaseAction[]} */
function claimedActions(c, actor) {
  const can = (/** @type {string} */ p) => actor.permissions.includes(p);
  const mine = c.assignee_id === actor.userId && can('underwriting:decide');
  const decisions = makerMayApprove(c)
    ? MAKER_ACTIONS
    : MAKER_ACTIONS.filter((a) => !a.startsWith('approve'));
  return [...(mine ? decisions : []), ...when(can('underwriting:assign'), 'assign')];
}

/**
 * @param {CaseRow} c @param {Actor} actor
 * @param {(string | null)[]} [participants] everyone who took part in an approval of the case, when known (the case
 *   screen passes them from the decisions); otherwise the people on the case row
 * @returns {CaseAction[]} the actions the caller may take on the case now
 */
export function allowedCaseActions(c, actor, participants) {
  const can = (/** @type {string} */ p) => actor.permissions.includes(p);
  if (c.status === 'QUEUED') return can('underwriting:claim') ? ['claim'] : [];
  if (c.status === 'CLAIMED') return claimedActions(c, actor);
  if (c.status === 'DECIDED') return decidedActions(c, actor, participants);
  if (c.status !== 'PENDING_APPROVAL' || c.maker_id === actor.userId) return [];
  return [
    ...when(can('underwriting:approve-as-checker'), 'checker_approve'),
    ...when(can('underwriting:return'), 'checker_return'),
  ];
}

/**
 * Each checker decision: the permission it needs, its decision kind and default reason code, its state-machine action
 * and its audit action.
 * @type {Readonly<Record<'approve' | 'approveWithConditions' | 'return', { permission: string, kind: string, reasonCode: string, action: string, audited: string }>>}
 */
export const CHECKER = Object.freeze({
  approve: {
    permission: 'underwriting:approve-as-checker',
    kind: 'CHECKER_APPROVE',
    reasonCode: 'CHECKER_APPROVED',
    action: 'checker_approve',
    audited: 'underwriting_decision.checker_approved',
  },
  approveWithConditions: {
    permission: 'underwriting:approve-as-checker',
    kind: 'CHECKER_APPROVE',
    reasonCode: 'CHECKER_APPROVED',
    action: 'checker_approve_with_conditions',
    audited: 'underwriting_decision.checker_approved',
  },
  return: {
    permission: 'underwriting:return',
    kind: 'CHECKER_RETURN',
    reasonCode: 'CHECKER_RETURNED',
    action: 'checker_return',
    audited: 'underwriting_decision.returned',
  },
});

/** @param {string} status */
const illegal = (status) => new AppError('INVALID_STATE_TRANSITION', `The case is ${status}.`);

/** Claim (FR-UW-02): only a queued case; a case claimed by someone is 409 CONFLICT. @param {CaseRow} c @param {number} version */
export function checkClaim(c, version) {
  if (c.status === 'CLAIMED') throw new AppError('CONFLICT', 'The case is already claimed.');
  if (c.status !== 'QUEUED') throw illegal(c.status);
  assertVersion(c.version, version);
}

/**
 * Assign (finish run, task 1): only a claimed case, at its current version, to another member (review round 2).
 * @param {CaseRow} c @param {number} version @param {string | null} [assigneeId]
 */
export function checkAssign(c, version, assigneeId) {
  if (c.status !== 'CLAIMED') throw illegal(c.status);
  assertVersion(c.version, version);
  if (assigneeId === c.assignee_id) throw businessRule('The case is already assigned to this member.');
}

/**
 * A maker decision: only on a case the caller has claimed. A case a checker returned (maker_id set) cannot be approved
 * by its maker alone: it can be referred again or rejected (review round 1, finding 5); nor can a case above the maker
 * approval limit copied to it (task 3).
 * @param {CaseRow} c @param {Actor} actor @param {number} version @param {MakerDecision} decision
 */
export function checkMakerDecision(c, actor, version, decision) {
  if (c.status !== 'CLAIMED') throw illegal(c.status);
  if (c.assignee_id !== actor.userId) throw new AppError('CONFLICT', 'The case is claimed by another user.');
  assertVersion(c.version, version);
  if (!decision.startsWith('APPROVE')) return;
  if (c.maker_id)
    throw businessRule(
      'A case returned by a checker is approved only by a checker: refer it again or reject it.',
    );
  if (aboveLimit(c))
    throw businessRule(
      'The amount is above the product’s maker approval limit: refer the case to a checker.',
    );
}

/**
 * A checker decision (FR-UW-04): only on a referred case, and never by anyone who referred it, now or before it changed
 * hands (422), whatever the caller's permissions. The database refuses the same (CHECK constraints and a trigger).
 * @param {CaseRow} c @param {Actor} actor @param {number} version @param {string[]} makers everyone who referred the case
 */
export function checkChecker(c, actor, version, makers) {
  if (c.status !== 'PENDING_APPROVAL') throw illegal(c.status);
  assertVersion(c.version, version);
  if (c.maker_id === actor.userId || makers.includes(actor.userId))
    throw businessRule('A maker of the referral cannot check it.');
}

/**
 * Conditions met (task 4): only a conditionally approved case whose conditions are not confirmed yet, at its current
 * version; above the copied limit never by anyone who took part in the approval (422).
 * @param {CaseRow} c @param {Actor} actor @param {number} version @param {string[]} participants
 */
export function checkConditionsMet(c, actor, version, participants) {
  if (c.status !== 'DECIDED' || c.outcome !== 'CONDITIONALLY_APPROVED' || c.conditions_met_by)
    throw new AppError('INVALID_STATE_TRANSITION', 'The case has no conditions waiting to be confirmed.');
  assertVersion(c.version, version);
  if (aboveLimit(c) && participants.includes(actor.userId))
    throw businessRule(
      'Above the maker approval limit, conditions are confirmed by someone who took no part in the approval.',
    );
}

/** An override needs a justification (FR-UW-05). @param {boolean} override @param {string | undefined} justification */
export function assertJustified(override, justification) {
  if (override && !justification)
    throw validation('A decision against the recommendation needs a justification.', [
      { path: 'justification', message: 'Required for an override' },
    ]);
}

/** @param {string | null} amountMinor @param {string | null} currency */
const money = (amountMinor, currency) =>
  typeof amountMinor === 'string' && typeof currency === 'string' ? { amountMinor, currency } : null;

/** @param {CaseRow} c @param {Actor} actor @param {(string | null)[]} [participants] @returns {import('@credx/contracts/responses').UnderwritingCase} */
export const toCaseDto = (c, actor, participants) => ({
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
  allowedActions: allowedCaseActions(c, actor, participants),
  version: c.version,
  createdAt: c.created_at.toISOString(),
  updatedAt: c.updated_at.toISOString(),
});

/** @param {import('./underwriting.repository.js').DecisionRow} d @returns {import('@credx/contracts/responses').UnderwritingDecision} */
export const toDecisionDto = (d) => ({
  id: d.id,
  kind: d.kind,
  decidedBy: d.decided_by,
  makerId: d.maker_id,
  reasonCodes: d.reason_codes,
  conditions: d.conditions,
  justification: d.justification,
  isOverride: d.is_override,
  recommendation: d.recommendation,
  createdAt: d.created_at.toISOString(),
});
