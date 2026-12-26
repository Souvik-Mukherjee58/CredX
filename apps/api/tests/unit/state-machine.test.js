import {
  STATES,
  nextState,
  allowedActions,
  allTransitions,
  TERMINAL,
} from '../../src/modules/loan-applications/state-machine.js';

describe('FR-APP-02 loan application state machine', () => {
  const legal = new Set(allTransitions().map((t) => `${t.from}:${t.action}`));
  const actions = [...new Set(allTransitions().map((t) => t.action))];

  it('FR-APP-02 every listed transition reaches its target', () => {
    for (const t of allTransitions()) expect(nextState(t.from, t.action)).toBe(t.to);
    expect(allTransitions()).toHaveLength(20); // 19, plus checker_approve_with_conditions (finish run, task 4)
  });

  it('FR-APP-02 every unlisted (state, action) pair is illegal', () => {
    for (const s of STATES)
      for (const a of actions) if (!legal.has(`${s}:${a}`)) expect(nextState(s, a)).toBeNull();
  });

  it('FR-APP-02 terminal states allow nothing', () => {
    for (const s of TERMINAL) expect(actions.every((a) => nextState(s, a) === null)).toBe(true);
  });

  it('FR-APP-04 allowedActions depends on status and applications:submit', () => {
    expect(allowedActions('DRAFT', ['applications:submit'])).toEqual(['submit', 'withdraw']);
    expect(allowedActions('SUBMITTED', ['applications:submit'])).toEqual(['withdraw']);
    expect(allowedActions('DRAFT', ['applications:read'])).toEqual([]);
  });
});
