// LoanApplication state machine, copied from 06 Domain model (FR-APP-02). Pure: no I/O.
// Any (state, action) pair not listed is an illegal transition (409 INVALID_STATE_TRANSITION).

export const STATES = Object.freeze([
  'DRAFT',
  'SUBMITTED',
  'IN_ASSESSMENT',
  'ASSESSED',
  'IN_UNDERWRITING',
  'PENDING_APPROVAL',
  'APPROVED',
  'CONDITIONALLY_APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
  'BOOKED',
]);

export const TERMINAL = Object.freeze(['REJECTED', 'WITHDRAWN', 'EXPIRED', 'BOOKED']);

/** @type {Record<string, Record<string, string>>} state -> action -> next state */
const TRANSITIONS = {
  DRAFT: { submit: 'SUBMITTED', withdraw: 'WITHDRAWN' },
  SUBMITTED: { start_assessment: 'IN_ASSESSMENT', withdraw: 'WITHDRAWN' },
  IN_ASSESSMENT: { complete_assessment: 'ASSESSED', fail_assessment: 'SUBMITTED' },
  ASSESSED: { create_case: 'IN_UNDERWRITING', withdraw: 'WITHDRAWN' },
  IN_UNDERWRITING: {
    refer_to_checker: 'PENDING_APPROVAL',
    approve: 'APPROVED',
    approve_with_conditions: 'CONDITIONALLY_APPROVED',
    reject: 'REJECTED',
    withdraw: 'WITHDRAWN',
  },
  PENDING_APPROVAL: { checker_approve: 'APPROVED', checker_return: 'IN_UNDERWRITING' },
  CONDITIONALLY_APPROVED: { conditions_met: 'APPROVED', expire: 'EXPIRED' },
  APPROVED: { book: 'BOOKED', expire: 'EXPIRED' },
};

/** User actions exposed as `allowedActions` and /actions/{verb} routes. */
export const USER_ACTIONS = Object.freeze(['submit', 'withdraw']);

/** Actions that require a reason (400 VALIDATION_FAILED without one). */
export const REASON_REQUIRED = Object.freeze(['withdraw', 'reject', 'checker_return']);

/** @param {string} from @param {string} action @returns {string | null} */
export function nextState(from, action) {
  return TRANSITIONS[from]?.[action] ?? null;
}

/** @param {string} status @param {string[]} permissions @returns {string[]} */
export function allowedActions(status, permissions) {
  if (!permissions.includes('applications:submit')) return [];
  return USER_ACTIONS.filter((a) => nextState(status, a) !== null);
}

/** Every (from, action, to) triple, for the transition test suite. */
export function allTransitions() {
  return Object.entries(TRANSITIONS).flatMap(([from, actions]) =>
    Object.entries(actions).map(([action, to]) => ({ from, action, to })),
  );
}
