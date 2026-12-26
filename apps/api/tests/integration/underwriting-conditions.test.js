// Conditional approvals (finish run, task 4): POST /underwriting/cases/{id}/conditions-met takes a conditionally approved
// application to APPROVED, with a permission check, a reason, a state-history row, audit events and an outbox event.
// Above the maker approval limit, no one who took part in the conditional approval may confirm its conditions alone;
// the service and the database both refuse it. A checker may now approve a referral with conditions.
import { randomUUID } from 'node:crypto';
import { bearer } from '../helpers/harness.js';
import { inOrgTx } from '../../src/platform/db.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

const LIMIT = '50000000';
const CONDITIONAL = {
  decision: 'APPROVE_WITH_CONDITIONS',
  reasonCodes: ['INCOME_VERIFIED'],
  conditions: ['Latest salary slip'],
};
const REASON = { reason: 'Salary slip received and checked' };

/** @param {{ id: string, version: number }} kase @param {string} token @param {unknown} [body] */
const confirm = (kase, token, body = REASON) => w.act(`${kase.id}/conditions-met`, token, kase.version, body);

/** A case the maker approved with conditions. @param {Parameters<typeof w.claimed>[1]} [opts] */
async function conditional(opts) {
  const { app, kase } = await w.claimed(w.as.UNDERWRITER, opts);
  const res = await w.decide(kase, w.as.UNDERWRITER.token, CONDITIONAL);
  expect([res.status, res.body.data.outcome]).toEqual([200, 'CONDITIONALLY_APPROVED']);
  return { app, kase: res.body.data };
}

/** A case above the limit, referred by the maker and approved with conditions by the checker SENIOR_2. */
async function checkerConditional() {
  const { app, kase } = await w.claimed(w.as.UNDERWRITER, { amountMinor: '60000000', limitMinor: LIMIT });
  const referred = await w.decide(kase, w.as.UNDERWRITER.token, {
    decision: 'REFER_TO_CHECKER',
    reasonCodes: ['ABOVE_LIMIT'],
  });
  const res = await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, referred.body.data.version, {
    conditions: ['Guarantor documents'],
  });
  expect(res.status).toBe(200);
  return { app, kase: res.body.data };
}

/** @param {string} id */
const caseRow = (id) => w.t.admin('underwriting_cases').where({ id }).first();

/** @param {(tx: import('knex').Knex.Transaction) => Promise<unknown>} fn */
const asApp = (fn) => inOrgTx(w.t.stores.db, w.o.orgId, fn);

describe('POST /underwriting/cases/{id}/conditions-met', () => {
  it('approves the application with a reason, history, audit, an outbox event and an idempotent replay', async () => {
    const { app, kase } = await conditional();
    const before = await w.t.admin('loan_applications').where({ id: app.id }).first('decided_at');
    const key = randomUUID();
    const send = () =>
      w.t
        .api()
        .post(`/api/v1/underwriting/cases/${kase.id}/conditions-met`)
        .set(bearer(w.as.UNDERWRITER.token))
        .set('If-Match', `"${kase.version}"`)
        .set('Idempotency-Key', key)
        .send(REASON);
    const res = await send();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'DECIDED',
      outcome: 'CONDITIONALLY_APPROVED',
      conditionsMetBy: w.as.UNDERWRITER.userId,
      allowedActions: [],
      version: kase.version + 1,
    });
    expect(res.body.data.conditionsMetAt).toEqual(expect.any(String));
    expect((await send()).body.data.version).toBe(kase.version + 1);
    const row = await w.t.admin('loan_applications').where({ id: app.id }).first('status', 'decided_at');
    expect(row).toEqual({ status: 'APPROVED', decided_at: before.decided_at });
    const history = await w.t
      .admin('application_state_history')
      .where({ application_id: app.id, action: 'conditions_met' });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      from_status: 'CONDITIONALLY_APPROVED',
      to_status: 'APPROVED',
      reason: REASON.reason,
      actor_id: w.as.UNDERWRITER.userId,
    });
    const audits = await w.t
      .admin('audit_events')
      .whereIn('entity_id', [app.id, kase.id])
      .select('action', 'after');
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['underwriting_case.conditions_met']));
    expect(audits.find((a) => a.action === 'underwriting_case.conditions_met')?.after).toMatchObject(REASON);
    const events = await w.t
      .admin('outbox_events')
      .where({ aggregate_id: app.id, event_type: 'loan_application.conditions_met' });
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ fromStatus: 'CONDITIONALLY_APPROVED', toStatus: 'APPROVED' });
  });

  it('needs a reason (400), underwriting:decide (403), the current version (409) and a conditional approval (409)', async () => {
    const { kase } = await conditional();
    expect((await confirm(kase, w.as.UNDERWRITER.token, {})).status).toBe(400);
    for (const who of [w.as.AUDITOR, w.as.CREDIT_ANALYST, w.as.RISK_MANAGER])
      expect((await confirm(kase, who.token)).status).toBe(403);
    const stale = await confirm({ ...kase, version: kase.version - 1 }, w.as.UNDERWRITER.token);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'VERSION_MISMATCH']);
    const { kase: open } = await w.claimed();
    const notConditional = await confirm(open, w.as.UNDERWRITER.token);
    expect([notConditional.status, notConditional.body.error.code]).toEqual([
      409,
      'INVALID_STATE_TRANSITION',
    ]);
    const ok = await confirm(kase, w.as.UNDERWRITER.token);
    expect(ok.status).toBe(200);
    const twice = await confirm(ok.body.data, w.as.UNDERWRITER.token);
    expect([twice.status, twice.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
  });

  it('two confirmations at once: exactly one wins', async () => {
    const { kase } = await conditional();
    const both = await Promise.all([
      confirm(kase, w.as.UNDERWRITER.token),
      confirm(kase, w.as.UNDERWRITER_2.token),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('within the limit the maker who approved with conditions may confirm them alone', async () => {
    const { kase } = await conditional({ amountMinor: LIMIT, limitMinor: LIMIT });
    expect(kase.allowedActions).toEqual(['conditions_met']);
    expect((await confirm(kase, w.as.UNDERWRITER.token)).status).toBe(200);
  });
});

describe('above the limit', () => {
  it('a checker approves a referral with conditions: the application is conditionally approved', async () => {
    const { app, kase } = await checkerConditional();
    expect(kase).toMatchObject({ outcome: 'CONDITIONALLY_APPROVED', checkerId: w.as.SENIOR_2.userId });
    expect(await w.appStatus(app.id)).toBe('CONDITIONALLY_APPROVED');
    const decision = await w.t
      .admin('underwriting_decisions')
      .where({ case_id: kase.id, kind: 'CHECKER_APPROVE' })
      .first();
    expect(decision.conditions).toEqual(['Guarantor documents']);
  });

  it('no one who took part in the approval confirms the conditions alone (422); someone else does', async () => {
    const { app, kase } = await checkerConditional();
    for (const who of [w.as.SENIOR_2, w.as.UNDERWRITER]) {
      const res = await confirm(kase, who.token);
      expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    }
    const checkerView = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.SENIOR_2.token));
    expect(checkerView.body.data.case.allowedActions).toEqual([]);
    const ok = await confirm(kase, w.as.SENIOR_UNDERWRITER.token);
    expect([ok.status, ok.body.data.conditionsMetBy]).toEqual([200, w.as.SENIOR_UNDERWRITER.userId]);
    expect(await w.appStatus(app.id)).toBe('APPROVED');
  });

  it('the database refuses a confirmation by a participant, on a case that is not conditional, or a changed one', async () => {
    const { kase } = await checkerConditional();
    for (const who of [w.as.SENIOR_2, w.as.UNDERWRITER])
      await expect(
        asApp((tx) =>
          tx('underwriting_cases')
            .where({ id: kase.id })
            .update({ conditions_met_by: who.userId, conditions_met_at: new Date() }),
        ),
      ).rejects.toThrow(/took part/);
    const { kase: approved } = await w.claimed();
    await w.decide(approved, w.as.UNDERWRITER.token, { decision: 'APPROVE', reasonCodes: ['OK_CODE'] });
    await expect(
      asApp((tx) =>
        tx('underwriting_cases')
          .where({ id: approved.id })
          .update({ conditions_met_by: w.as.UNDERWRITER_2.userId, conditions_met_at: new Date() }),
      ),
    ).rejects.toThrow(/ck_underwriting_cases_conditions_met/);
    const ok = await confirm(kase, w.as.SENIOR_UNDERWRITER.token);
    expect(ok.status).toBe(200);
    await expect(
      asApp((tx) =>
        tx('underwriting_cases')
          .where({ id: kase.id })
          .update({ conditions_met_by: w.as.UNDERWRITER_2.userId }),
      ),
    ).rejects.toThrow(/fixed/);
    expect(await caseRow(kase.id)).toMatchObject({ conditions_met_by: w.as.SENIOR_UNDERWRITER.userId });
  });
});
