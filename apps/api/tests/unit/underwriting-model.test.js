// Pure underwriting rules (FR-UW-02 to FR-UW-05): allowed actions per case and caller, the checks before each action,
// overrides and justification.
import {
  allowedCaseActions,
  isOverride,
  checkClaim,
  checkMakerDecision,
  checkChecker,
  checkAssign,
  checkConditionsMet,
  CHECKER,
  aboveLimit,
  assertJustified,
  DECISIONS,
  OPEN,
} from '../../src/modules/underwriting/underwriting.model.js';
import { toCaseDto, toDecisionDto } from '../../src/modules/underwriting/underwriting.dto.js';
import { PERMISSION_MATRIX, permissionsForRole } from '@credx/contracts/permissions';

const at = new Date('2026-12-26T10:00:00.000Z');
/** @param {Partial<import('../../src/modules/underwriting/underwriting.repository.js').CaseRow>} over */
const kase = (over = {}) => ({
  organization_id: 'o',
  id: 'c',
  application_id: 'a',
  product_id: 'p',
  status: 'QUEUED',
  recommendation: 'REFER',
  score_id: null,
  assignee_id: null,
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
const user = (/** @type {string} */ role, userId = 'u1') => ({
  userId,
  permissions: permissionsForRole(role),
});
/** @param {() => void} fn */
const codeOf = (fn) => {
  try {
    fn();
    return null;
  } catch (err) {
    return /** @type {{ code: string }} */ (err).code;
  }
};

describe('allowed actions', () => {
  it('a queued case can be claimed by underwriting roles only', () => {
    expect(allowedCaseActions(kase(), user('UNDERWRITER'))).toEqual(['claim']);
    expect(allowedCaseActions(kase(), user('SENIOR_UNDERWRITER'))).toEqual(['claim']);
    expect(allowedCaseActions(kase(), user('AUDITOR'))).toEqual([]);
    expect(allowedCaseActions(kase(), user('CREDIT_ANALYST'))).toEqual([]);
  });

  it('a claimed case offers the maker decisions to its assignee only', () => {
    const c = kase({ status: 'CLAIMED', assignee_id: 'u1' });
    expect(allowedCaseActions(c, user('UNDERWRITER'))).toEqual([
      'approve',
      'approve_with_conditions',
      'reject',
      'refer_to_checker',
    ]);
    expect(allowedCaseActions(c, user('UNDERWRITER', 'u2'))).toEqual([]);
    expect(allowedCaseActions(c, user('AUDITOR'))).toEqual([]);
  });

  it('a claimed case offers assign to a holder of underwriting:assign, assignee or not (task 1)', () => {
    const c = kase({ status: 'CLAIMED', assignee_id: 'u1' });
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u2'))).toEqual(['assign']);
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER'))).toEqual([
      'approve',
      'approve_with_conditions',
      'reject',
      'refer_to_checker',
      'assign',
    ]);
    for (const status of ['QUEUED', 'PENDING_APPROVAL', 'DECIDED'])
      expect(allowedCaseActions(kase({ status, assignee_id: 'u1' }), user('ORG_OWNER', 'u9'))).not.toContain(
        'assign',
      );
  });

  it('a referred case offers checker actions to anyone but its maker, by permission', () => {
    const c = kase({ status: 'PENDING_APPROVAL', assignee_id: 'u1', maker_id: 'u1' });
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u1'))).toEqual([]);
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u2'))).toEqual([
      'checker_approve',
      'checker_return',
    ]);
    expect(allowedCaseActions(c, user('UNDERWRITER', 'u2'))).toEqual([]);
    expect(allowedCaseActions(c, { userId: 'u3', permissions: ['underwriting:return'] })).toEqual([
      'checker_return',
    ]);
    expect(allowedCaseActions(c, { userId: 'u3', permissions: ['underwriting:approve-as-checker'] })).toEqual(
      ['checker_approve'],
    );
  });

  it('a finished case offers nothing', () => {
    for (const status of ['NEW', 'DECIDED', 'CLOSED'])
      expect(allowedCaseActions(kase({ status, assignee_id: 'u1' }), user('ORG_OWNER'))).toEqual([]);
    expect(OPEN).toEqual(['NEW', 'QUEUED', 'CLAIMED', 'PENDING_APPROVAL']);
  });

  it('the checker permissions are held by different roles than plain underwriters (03 matrix)', () => {
    expect(PERMISSION_MATRIX['underwriting:approve-as-checker']).not.toContain('UNDERWRITER');
    expect(PERMISSION_MATRIX['underwriting:decide']).toContain('UNDERWRITER');
  });
});

describe('checks before each action', () => {
  it('claim: queued only; claimed is CONFLICT; a stale version is VERSION_MISMATCH', () => {
    expect(codeOf(() => checkClaim(kase(), 3))).toBeNull();
    expect(codeOf(() => checkClaim(kase(), 2))).toBe('VERSION_MISMATCH');
    expect(codeOf(() => checkClaim(kase({ status: 'CLAIMED', assignee_id: 'u2' }), 3))).toBe('CONFLICT');
    for (const status of ['NEW', 'PENDING_APPROVAL', 'DECIDED', 'CLOSED'])
      expect(codeOf(() => checkClaim(kase({ status }), 3))).toBe('INVALID_STATE_TRANSITION');
  });

  it('maker decision: on the caller’s own claimed case at the current version', () => {
    const mine = kase({ status: 'CLAIMED', assignee_id: 'u1' });
    expect(codeOf(() => checkMakerDecision(mine, user('UNDERWRITER'), 3, 'APPROVE'))).toBeNull();
    expect(codeOf(() => checkMakerDecision(mine, user('UNDERWRITER'), 4, 'APPROVE'))).toBe(
      'VERSION_MISMATCH',
    );
    expect(codeOf(() => checkMakerDecision(mine, user('UNDERWRITER', 'u2'), 3, 'APPROVE'))).toBe('CONFLICT');
    expect(codeOf(() => checkMakerDecision(kase(), user('UNDERWRITER'), 3, 'APPROVE'))).toBe(
      'INVALID_STATE_TRANSITION',
    );
  });

  it('a returned case (maker set) can be referred again or rejected by its maker, never approved alone', () => {
    const returned = kase({ status: 'CLAIMED', assignee_id: 'u1', maker_id: 'u1' });
    for (const d of ['APPROVE', 'APPROVE_WITH_CONDITIONS'])
      expect(codeOf(() => checkMakerDecision(returned, user('UNDERWRITER'), 3, /** @type {any} */ (d)))).toBe(
        'BUSINESS_RULE_VIOLATION',
      );
    for (const d of ['REJECT', 'REFER_TO_CHECKER'])
      expect(
        codeOf(() => checkMakerDecision(returned, user('UNDERWRITER'), 3, /** @type {any} */ (d))),
      ).toBeNull();
  });

  it('checker: a referred case, current version, never by its maker (422)', () => {
    const referred = kase({ status: 'PENDING_APPROVAL', assignee_id: 'u1', maker_id: 'u1' });
    expect(codeOf(() => checkChecker(referred, user('SENIOR_UNDERWRITER', 'u2'), 3, []))).toBeNull();
    expect(codeOf(() => checkChecker(referred, user('SENIOR_UNDERWRITER', 'u1'), 3, []))).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    expect(codeOf(() => checkChecker(referred, user('SENIOR_UNDERWRITER', 'u2'), 1, []))).toBe(
      'VERSION_MISMATCH',
    );
    expect(
      codeOf(() =>
        checkChecker(kase({ status: 'CLAIMED', assignee_id: 'u1' }), user('ORG_OWNER', 'u2'), 3, []),
      ),
    ).toBe('INVALID_STATE_TRANSITION');
  });

  it('checker: never anyone who referred the case before it changed hands (task 1)', () => {
    const referred = kase({ status: 'PENDING_APPROVAL', assignee_id: 'u2', maker_id: 'u2' });
    expect(codeOf(() => checkChecker(referred, user('SENIOR_UNDERWRITER', 'u1'), 3, ['u1', 'u2']))).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    expect(
      codeOf(() => checkChecker(referred, user('SENIOR_UNDERWRITER', 'u3'), 3, ['u1', 'u2'])),
    ).toBeNull();
  });

  it('assign: a claimed case at the current version only (task 1)', () => {
    const claimed = kase({ status: 'CLAIMED', assignee_id: 'u1' });
    expect(codeOf(() => checkAssign(claimed, 3))).toBeNull();
    expect(codeOf(() => checkAssign(claimed, 2))).toBe('VERSION_MISMATCH');
    for (const status of ['NEW', 'QUEUED', 'PENDING_APPROVAL', 'DECIDED', 'CLOSED'])
      expect(codeOf(() => checkAssign(kase({ status }), 3))).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('the maker approval limit (task 3)', () => {
  const limited = (/** @type {string} */ amount) =>
    kase({
      status: 'CLAIMED',
      assignee_id: 'u1',
      amount_minor: amount,
      currency: 'INR',
      approval_limit_minor: '1000',
    });

  it('compares integer minor units exactly: equal is within, one more is above', () => {
    expect(aboveLimit(limited('999'))).toBe(false);
    expect(aboveLimit(limited('1000'))).toBe(false);
    expect(aboveLimit(limited('1001'))).toBe(true);
    expect(aboveLimit(limited('900719925474099300'))).toBe(true);
    expect(aboveLimit(kase({ amount_minor: '999999999', approval_limit_minor: null }))).toBe(false);
  });

  it('above the limit the maker may reject or refer, never approve alone', () => {
    const above = limited('1001');
    expect(allowedCaseActions(above, user('UNDERWRITER'))).toEqual(['reject', 'refer_to_checker']);
    for (const d of ['APPROVE', 'APPROVE_WITH_CONDITIONS'])
      expect(codeOf(() => checkMakerDecision(above, user('UNDERWRITER'), 3, /** @type {any} */ (d)))).toBe(
        'BUSINESS_RULE_VIOLATION',
      );
    for (const d of ['REJECT', 'REFER_TO_CHECKER'])
      expect(
        codeOf(() => checkMakerDecision(above, user('UNDERWRITER'), 3, /** @type {any} */ (d))),
      ).toBeNull();
    expect(codeOf(() => checkMakerDecision(limited('1000'), user('UNDERWRITER'), 3, 'APPROVE'))).toBeNull();
  });

  it('the case shows its copied amount and limit, or null for a case queued without them', () => {
    expect(toCaseDto(limited('1001'), user('UNDERWRITER'))).toMatchObject({
      amount: { amountMinor: '1001', currency: 'INR' },
      approvalLimit: { amountMinor: '1000', currency: 'INR' },
    });
    expect(toCaseDto(kase(), user('UNDERWRITER'))).toMatchObject({ amount: null, approvalLimit: null });
  });
});

describe('conditions met (task 4)', () => {
  const conditional = (/** @type {Record<string, unknown>} */ over = {}) =>
    kase({ status: 'DECIDED', outcome: 'CONDITIONALLY_APPROVED', assignee_id: 'u1', ...over });
  const above = { amount_minor: '1001', currency: 'INR', approval_limit_minor: '1000' };

  it('is offered once, to holders of underwriting:decide, on a conditional approval only', () => {
    expect(allowedCaseActions(conditional(), user('UNDERWRITER'))).toEqual(['conditions_met']);
    expect(allowedCaseActions(conditional(), user('UNDERWRITER', 'u7'))).toEqual(['conditions_met']);
    expect(allowedCaseActions(conditional(), user('AUDITOR'))).toEqual([]);
    expect(allowedCaseActions(conditional({ conditions_met_by: 'u2' }), user('UNDERWRITER'))).toEqual([]);
    expect(allowedCaseActions(conditional({ outcome: 'APPROVED' }), user('UNDERWRITER'))).toEqual([]);
  });

  it('above the limit it is not offered to the case’s assignee, maker or checker', () => {
    const c = conditional({ ...above, maker_id: 'u1', checker_id: 'u2' });
    for (const id of ['u1', 'u2']) expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', id))).toEqual([]);
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u3'))).toEqual(['conditions_met']);
  });

  it('the screen uses the participants the service checks, when it is given them (review round 1)', () => {
    const c = conditional({ ...above, maker_id: 'u2', assignee_id: 'u2', checker_id: 'u3' });
    // u1 referred the case before it was reassigned: not on the row, but a participant.
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u1'))).toEqual(['conditions_met']);
    expect(allowedCaseActions(c, user('SENIOR_UNDERWRITER', 'u1'), ['u1', 'u2', 'u3'])).toEqual([]);
  });

  it('checks the state, the version, and above the limit every participant', () => {
    expect(codeOf(() => checkConditionsMet(conditional(), user('UNDERWRITER'), 3, ['u1']))).toBeNull();
    expect(codeOf(() => checkConditionsMet(conditional(), user('UNDERWRITER'), 2, []))).toBe(
      'VERSION_MISMATCH',
    );
    for (const c of [
      kase({ status: 'CLAIMED', assignee_id: 'u1' }),
      conditional({ outcome: 'APPROVED' }),
      conditional({ conditions_met_by: 'u9' }),
    ])
      expect(codeOf(() => checkConditionsMet(c, user('UNDERWRITER'), 3, []))).toBe(
        'INVALID_STATE_TRANSITION',
      );
    const c = conditional(above);
    expect(codeOf(() => checkConditionsMet(c, user('UNDERWRITER', 'u5'), 3, ['u4', 'u5']))).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    expect(codeOf(() => checkConditionsMet(c, user('UNDERWRITER', 'u6'), 3, ['u4', 'u5']))).toBeNull();
  });

  it('a checker approval with conditions applies the conditional state-machine action', () => {
    expect(CHECKER.approveWithConditions).toMatchObject({
      kind: 'CHECKER_APPROVE',
      action: 'checker_approve_with_conditions',
    });
    expect(CHECKER.approve.action).toBe('checker_approve');
    expect(CHECKER.return).toMatchObject({ kind: 'CHECKER_RETURN', permission: 'underwriting:return' });
  });

  it('the DTO carries who confirmed the conditions and when', () => {
    const at = new Date('2026-12-27T10:00:00.000Z');
    expect(
      toCaseDto(conditional({ conditions_met_by: 'u2', conditions_met_at: at }), user('UNDERWRITER')),
    ).toMatchObject({
      conditionsMetBy: 'u2',
      conditionsMetAt: '2026-12-27T10:00:00.000Z',
    });
  });
});

describe('FR-UW-05 overrides', () => {
  it.each([
    ['APPROVE', 'DECLINE', true],
    ['APPROVE_WITH_CONDITIONS', 'DECLINE', true],
    ['REJECT', 'DECLINE', false],
    ['REFER_TO_CHECKER', 'DECLINE', false],
    ['REJECT', 'APPROVE', true],
    ['APPROVE', 'APPROVE', false],
    ['APPROVE_WITH_CONDITIONS', 'APPROVE', false],
    ['REFER_TO_CHECKER', 'APPROVE', false],
    ['APPROVE', 'REFER', false],
    ['REJECT', 'REFER', false],
    ['APPROVE', null, false],
  ])('%s against %s is an override: %s', (decision, recommendation, expected) => {
    expect(isOverride(/** @type {any} */ (decision), recommendation)).toBe(expected);
  });

  it('an override needs a justification; anything else does not', () => {
    expect(codeOf(() => assertJustified(true, undefined))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => assertJustified(true, ''))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => assertJustified(true, 'verified'))).toBeNull();
    expect(codeOf(() => assertJustified(false, undefined))).toBeNull();
  });

  it('each maker decision maps to its state-machine action and outcome', () => {
    expect(DECISIONS).toEqual({
      APPROVE: { action: 'approve', outcome: 'APPROVED' },
      APPROVE_WITH_CONDITIONS: { action: 'approve_with_conditions', outcome: 'CONDITIONALLY_APPROVED' },
      REJECT: { action: 'reject', outcome: 'REJECTED' },
      REFER_TO_CHECKER: { action: 'refer_to_checker', outcome: null },
    });
  });
});

describe('shapes', () => {
  it('case and decision DTOs carry every field', () => {
    const c = kase({
      status: 'DECIDED',
      outcome: 'APPROVED',
      maker_id: 'm',
      checker_id: 'k',
      assignee_id: 'm',
      amount_minor: '5000',
      currency: 'INR',
      approval_limit_minor: '9000',
    });
    expect(toCaseDto(c, user('AUDITOR'))).toEqual({
      id: 'c',
      applicationId: 'a',
      productId: 'p',
      status: 'DECIDED',
      recommendation: 'REFER',
      scoreId: null,
      amount: { amountMinor: '5000', currency: 'INR' },
      approvalLimit: { amountMinor: '9000', currency: 'INR' },
      conditionsMetBy: null,
      conditionsMetAt: null,
      assigneeId: 'm',
      makerId: 'm',
      checkerId: 'k',
      outcome: 'APPROVED',
      allowedActions: [],
      version: 3,
      createdAt: at.toISOString(),
      updatedAt: at.toISOString(),
    });
    expect(
      toDecisionDto(
        {
          organization_id: 'o',
          id: 'd',
          case_id: 'c',
          application_id: 'a',
          kind: 'REJECT',
          decided_by: 'u',
          maker_id: null,
          reason_codes: ['DTI_TOO_HIGH'],
          conditions: [],
          justification: null,
          is_override: false,
          recommendation: 'REFER',
          case_version: 4,
          created_at: at,
        },
        new Map([['u', 'Asha Rao']]),
      ),
    ).toEqual({
      id: 'd',
      kind: 'REJECT',
      decidedBy: 'u',
      decidedByName: 'Asha Rao',
      makerId: null,
      reasonCodes: ['DTI_TOO_HIGH'],
      conditions: [],
      justification: null,
      isOverride: false,
      recommendation: 'REFER',
      createdAt: at.toISOString(),
    });
  });
});
