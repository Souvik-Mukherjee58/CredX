// What a refused underwriting action tells the caller, what a checker decision records, and when a case's row alone is
// not enough to say what a person may do.
import {
  allowedCaseActions,
  assertJustified,
  CHECKER,
  checkAssign,
  checkChecker,
  checkClaim,
  checkConditionsMet,
  checkMakerDecision,
  needsApprovers,
} from '../../src/modules/underwriting/underwriting.model.js';

const at = new Date('2026-12-26T10:00:00.000Z');
/** @param {Partial<import('../../src/modules/underwriting/underwriting.repository.js').CaseRow>} over */
const kase = (over = {}) => ({
  organization_id: 'o',
  id: 'c',
  application_id: 'a',
  product_id: 'p',
  status: 'CLAIMED',
  recommendation: 'REFER',
  score_id: null,
  assignee_id: 'u1',
  maker_id: null,
  checker_id: null,
  outcome: null,
  amount_minor: null,
  currency: null,
  approval_limit_minor: null,
  conditions_met_by: null,
  conditions_met_at: null,
  version: 3,
  created_at: at,
  updated_at: at,
  ...over,
});
const above = { amount_minor: '1001', currency: 'INR', approval_limit_minor: '1000' };
const within = { ...above, amount_minor: '1000' };
const conditional = { status: 'DECIDED', outcome: 'CONDITIONALLY_APPROVED' };
const u1 = { userId: 'u1', permissions: [] };
const u2 = { userId: 'u2', permissions: [] };

describe('the reason given for a refusal', () => {
  /** @type {[string, () => void, string, string][]} */
  const refusals = [
    ['claiming a claimed case', () => checkClaim(kase(), 3), 'CONFLICT', 'The case is already claimed.'],
    [
      'claiming a decided case',
      () => checkClaim(kase({ status: 'DECIDED' }), 3),
      'INVALID_STATE_TRANSITION',
      'The case is DECIDED.',
    ],
    [
      'assigning a case to the member who has it',
      () => checkAssign(kase(), 3, 'u1'),
      'BUSINESS_RULE_VIOLATION',
      'The case is already assigned to this member.',
    ],
    [
      'deciding a case claimed by someone else',
      () => checkMakerDecision(kase(), u2, 3, 'REJECT'),
      'CONFLICT',
      'The case is claimed by another user.',
    ],
    [
      'approving alone a case a checker returned',
      () => checkMakerDecision(kase({ maker_id: 'u1' }), u1, 3, 'APPROVE'),
      'BUSINESS_RULE_VIOLATION',
      'A case returned by a checker is approved only by a checker: refer it again or reject it.',
    ],
    [
      'approving alone above the limit',
      () => checkMakerDecision(kase(above), u1, 3, 'APPROVE'),
      'BUSINESS_RULE_VIOLATION',
      'The amount is above the product’s maker approval limit: refer the case to a checker.',
    ],
    [
      'checking one’s own referral',
      () => checkChecker(kase({ status: 'PENDING_APPROVAL', maker_id: 'u1' }), u1, 3, []),
      'BUSINESS_RULE_VIOLATION',
      'A maker of the referral cannot check it.',
    ],
    [
      'confirming conditions there are none of',
      () => checkConditionsMet(kase({ status: 'DECIDED', outcome: 'APPROVED' }), u1, 3, []),
      'INVALID_STATE_TRANSITION',
      'The case has no conditions waiting to be confirmed.',
    ],
    [
      'confirming conditions of a case that is not decided',
      () => checkConditionsMet(kase({ outcome: 'CONDITIONALLY_APPROVED' }), u1, 3, []),
      'INVALID_STATE_TRANSITION',
      'The case has no conditions waiting to be confirmed.',
    ],
    [
      'confirming conditions of one’s own approval above the limit',
      () => checkConditionsMet(kase({ ...conditional, ...above }), u1, 3, ['u1']),
      'BUSINESS_RULE_VIOLATION',
      'Above the maker approval limit, conditions are confirmed by someone who took no part in the approval.',
    ],
  ];

  it.each(refusals)('%s', (_name, act, code, message) => {
    expect(act).toThrow(expect.objectContaining({ code, message }));
  });

  it('an override without a justification names the field to fill in', () => {
    expect(() => assertJustified(true, undefined)).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        message: 'A decision against the recommendation needs a justification.',
        details: [{ path: 'justification', message: 'Required for an override' }],
      }),
    );
  });

  it('assigning to another member is allowed', () => {
    expect(() => checkAssign(kase(), 3, 'u2')).not.toThrow();
  });
});

describe('whether the case’s row needs the earlier approvers', () => {
  it.each([
    ['a referred case', { status: 'PENDING_APPROVAL' }, true],
    ['a claimed case', above, false],
    ['conditions waiting, above the limit', { ...conditional, ...above }, true],
    ['conditions waiting, within the limit', { ...conditional, ...within }, false],
    ['conditions already met, above the limit', { ...conditional, ...above, conditions_met_by: 'u3' }, false],
    [
      'an approval without conditions, above the limit',
      { ...above, status: 'DECIDED', outcome: 'APPROVED' },
      false,
    ],
  ])('%s', (_name, over, expected) => {
    expect(needsApprovers(kase(over))).toBe(expected);
  });

  it('only a decided case offers to confirm conditions', () => {
    const actor = { userId: 'u2', permissions: ['underwriting:decide'] };
    expect(allowedCaseActions(kase(conditional), actor)).toEqual(['conditions_met']);
    expect(allowedCaseActions(kase({ ...conditional, status: 'CLOSED' }), actor)).toEqual([]);
  });
});

it('each checker decision has its permission, recorded kind, default reason and audit action', () => {
  const approval = {
    permission: 'underwriting:approve-as-checker',
    kind: 'CHECKER_APPROVE',
    reasonCode: 'CHECKER_APPROVED',
    audited: 'underwriting_decision.checker_approved',
  };
  expect(CHECKER).toEqual({
    approve: { ...approval, action: 'checker_approve' },
    approveWithConditions: { ...approval, action: 'checker_approve_with_conditions' },
    return: {
      permission: 'underwriting:return',
      kind: 'CHECKER_RETURN',
      reasonCode: 'CHECKER_RETURNED',
      action: 'checker_return',
      audited: 'underwriting_decision.returned',
    },
  });
});
