// FR-APP-02 state machine, property-based (quality run 2.4): the pure module agrees with a reference model typed in
// separately from the 06 Domain model diagram, on every generated (state, action) pair and on random walks.
import fc from 'fast-check';
import {
  STATES,
  TERMINAL,
  USER_ACTIONS,
  REASON_REQUIRED,
  nextState,
  allowedActions,
  allTransitions,
} from '../../src/modules/loan-applications/state-machine.js';

/** The 06 diagram as edges "FROM action TO", written independently of the implementation's table. */
const REFERENCE = new Set([
  'DRAFT submit SUBMITTED',
  'DRAFT withdraw WITHDRAWN',
  'SUBMITTED start_assessment IN_ASSESSMENT',
  'SUBMITTED withdraw WITHDRAWN',
  'IN_ASSESSMENT complete_assessment ASSESSED',
  'IN_ASSESSMENT fail_assessment SUBMITTED',
  'ASSESSED create_case IN_UNDERWRITING',
  'ASSESSED withdraw WITHDRAWN',
  'IN_UNDERWRITING refer_to_checker PENDING_APPROVAL',
  'IN_UNDERWRITING approve APPROVED',
  'IN_UNDERWRITING approve_with_conditions CONDITIONALLY_APPROVED',
  'IN_UNDERWRITING reject REJECTED',
  'IN_UNDERWRITING withdraw WITHDRAWN',
  'PENDING_APPROVAL checker_approve APPROVED',
  'PENDING_APPROVAL checker_approve_with_conditions CONDITIONALLY_APPROVED',
  'PENDING_APPROVAL checker_return IN_UNDERWRITING',
  'CONDITIONALLY_APPROVED conditions_met APPROVED',
  'CONDITIONALLY_APPROVED expire EXPIRED',
  'APPROVED book BOOKED',
  'APPROVED expire EXPIRED',
]);
const ACTIONS = [...new Set([...REFERENCE].map((e) => e.split(' ')[1])), 'delete', 'reopen', ''];

/** @param {string} from @param {string} action */
const reference = (from, action) => {
  const edge = [...REFERENCE].find((e) => e.startsWith(`${from} ${action} `));
  return edge ? edge.split(' ')[2] : null;
};

const state = fc.constantFrom(...STATES, 'UNKNOWN');
const action = fc.constantFrom(...ACTIONS);

describe('FR-APP-02 state machine properties', () => {
  it('agrees with the reference model on every (state, action) pair', () => {
    fc.assert(
      fc.property(state, action, (s, a) => nextState(s, a) === reference(s, a)),
      { numRuns: 1000 },
    );
    expect(new Set(allTransitions().map((t) => `${t.from} ${t.action} ${t.to}`))).toEqual(REFERENCE);
  });

  it('random walks from DRAFT stay inside the state set and stop at a terminal state', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (walk) => {
        let current = 'DRAFT';
        for (const a of walk) {
          const next = nextState(current, a);
          if (TERMINAL.includes(current) && next !== null) return false; // terminal states are absorbing
          if (next !== null) current = next;
          if (!STATES.includes(current)) return false;
        }
        return true;
      }),
      { numRuns: 500 },
    );
  });

  it('allowed actions are exactly the legal user actions, and only for applications:submit', () => {
    fc.assert(
      fc.property(fc.constantFrom(...STATES), fc.boolean(), (s, canSubmit) => {
        const allowed = allowedActions(s, canSubmit ? ['applications:submit'] : ['applications:read']);
        const legal = USER_ACTIONS.filter((a) => reference(s, a) !== null);
        return canSubmit ? JSON.stringify(allowed) === JSON.stringify(legal) : allowed.length === 0;
      }),
    );
  });

  it('actions that need a reason are real actions of the model', () => {
    for (const a of REASON_REQUIRED) expect(ACTIONS).toContain(a);
  });
});
