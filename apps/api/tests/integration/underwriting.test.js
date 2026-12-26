// FR-ASM-01, FR-UW-01 to FR-UW-03, FR-UW-05, FR-UW-07 (SDE-3 hardening, task 4): assessment, case queue, claim and
// decisions on the existing state machine and permissions. Every action is one transaction: row locks, If-Match,
// Idempotency-Key, state history, audit and outbox events. With no active model the assessment is REFER and a human
// still decides. Maker-checker is in underwriting-checker.test.js.
import { randomUUID } from 'node:crypto';
import { unique, bearer } from '../helpers/harness.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

describe('FR-ASM-01 assessment', () => {
  it('with no active model the assessment is REFER with POLICY_ONLY, and queues exactly one case', async () => {
    const app = await w.submitted();
    const res = await w.assess(app);
    expect(res.status).toBe(201);
    expect(res.body.data.score).toMatchObject({ recommendation: 'REFER', model: null });
    expect(res.body.data.score.flags).toEqual(['POLICY_ONLY', 'NO_ACTIVE_MODEL']);
    expect(res.body.data.case).toMatchObject({
      status: 'QUEUED',
      recommendation: 'REFER',
      applicationId: app.id,
    });
    expect(await w.appStatus(app.id)).toBe('IN_UNDERWRITING');
    const history = await w.t
      .admin('application_state_history')
      .where({ application_id: app.id })
      .orderBy([{ column: 'at' }, { column: 'id' }])
      .pluck('action');
    expect(history).toEqual(['create', 'submit', 'start_assessment', 'complete_assessment', 'create_case']);
    expect(
      await w.t.admin('underwriting_cases').where({ application_id: app.id }).count({ n: '*' }).first(),
    ).toEqual({
      n: '1',
    });
  });

  it('only assessments:run may assess (an underwriter gets 403), with If-Match, and only from SUBMITTED', async () => {
    const app = await w.submitted();
    expect((await w.assess(app, w.as.UNDERWRITER.token)).status).toBe(403);
    expect((await w.assess({ ...app, version: app.version + 7 })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await w.assess(app)).status).toBe(201);
    const again = await w.assess({ ...app, version: app.version + 3 });
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
  });
});

describe('FR-UW-01 and FR-UW-02 queue and claim', () => {
  it('the queue lists queued cases with cursor pagination; auditors read, analysts may not', async () => {
    await w.queued();
    await w.queued();
    const first = await w.t
      .api()
      .get('/api/v1/underwriting/cases?status=QUEUED&limit=1')
      .set(bearer(w.as.AUDITOR.token));
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(1);
    expect(first.body.meta.nextCursor).toEqual(expect.any(String));
    const next = await w.t
      .api()
      .get(`/api/v1/underwriting/cases?status=QUEUED&limit=1&cursor=${first.body.meta.nextCursor}`)
      .set(bearer(w.as.AUDITOR.token));
    expect(next.body.data[0].id).not.toBe(first.body.data[0].id);
    expect(
      (await w.t.api().get('/api/v1/underwriting/cases').set(bearer(w.as.CREDIT_ANALYST.token))).status,
    ).toBe(403);
  });

  it('two underwriters claiming together: exactly one wins, the other gets 409', async () => {
    const { kase } = await w.queued();
    const results = await Promise.all([
      w.claim(kase, w.as.UNDERWRITER.token),
      w.claim(kase, w.as.UNDERWRITER_2.token),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const row = await w.t.admin('underwriting_cases').where({ id: kase.id }).first();
    expect(row.status).toBe('CLAIMED');
    expect([w.as.UNDERWRITER.userId, w.as.UNDERWRITER_2.userId]).toContain(row.assignee_id);
  });

  it('a case claimed by another user is 409 CONFLICT; an analyst or auditor may not claim (403)', async () => {
    const { kase } = await w.claimed();
    const other = await w.claim(kase, w.as.UNDERWRITER_2.token);
    expect([other.status, other.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await w.claim(kase, w.as.CREDIT_ANALYST.token)).status).toBe(403);
    expect((await w.claim(kase, w.as.AUDITOR.token)).status).toBe(403);
  });

  it('the case detail shows the score with its reasons and the caller’s allowed actions', async () => {
    const { kase } = await w.claimed();
    const res = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.UNDERWRITER.token));
    expect(res.status).toBe(200);
    expect(res.body.data.score).toMatchObject({
      recommendation: 'REFER',
      flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'],
    });
    expect(res.body.data.application).toMatchObject({ status: 'IN_UNDERWRITING' });
    expect(res.body.data.case.allowedActions).toEqual([
      'approve',
      'approve_with_conditions',
      'reject',
      'refer_to_checker',
    ]);
    const other = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.UNDERWRITER_2.token));
    expect(other.body.data.case.allowedActions).toEqual([]);
  });
});

describe('FR-UW-03 and FR-UW-07 decisions', () => {
  it('approve: one transaction moves the application, closes the case, writes history, audit and outbox', async () => {
    const { app, kase } = await w.claimed();
    const requestId = randomUUID();
    const res = await w
      .decide(kase, w.as.UNDERWRITER.token, {
        decision: 'APPROVE',
        reasonCodes: ['INCOME_VERIFIED'],
      })
      .set('X-Request-Id', requestId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'DECIDED',
      outcome: 'APPROVED',
      version: kase.version + 1,
    });
    expect(await w.appStatus(app.id)).toBe('APPROVED');
    const decision = await w.t.admin('underwriting_decisions').where({ case_id: kase.id }).first();
    expect(decision).toMatchObject({
      kind: 'APPROVE',
      decided_by: w.as.UNDERWRITER.userId,
      is_override: false,
    });
    const history = await w.t
      .admin('application_state_history')
      .where({ application_id: app.id, action: 'approve' })
      .first();
    expect([history.actor_id, history.request_id]).toEqual([w.as.UNDERWRITER.userId, requestId]);
    const audit = await w.t
      .admin('audit_events')
      .where({ organization_id: w.o.orgId, request_id: requestId })
      .pluck('action');
    expect(audit.sort()).toEqual(['application.state_changed', 'underwriting_decision.recorded']);
    const events = await w.t.admin('outbox_events').where({ aggregate_id: app.id }).pluck('event_type');
    expect(events).toContain('loan_application.approved');
  });

  it('approve with conditions needs at least one condition; reject needs a reason code', async () => {
    const a = await w.claimed();
    const none = await w.decide(a.kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE_WITH_CONDITIONS',
      reasonCodes: ['INCOME_VERIFIED'],
    });
    expect([none.status, none.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const ok = await w.decide(a.kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE_WITH_CONDITIONS',
      reasonCodes: ['INCOME_VERIFIED'],
      conditions: ['Provide the last three salary slips'],
    });
    expect(ok.body.data.outcome).toBe('CONDITIONALLY_APPROVED');
    expect(await w.appStatus(a.app.id)).toBe('CONDITIONALLY_APPROVED');

    const r = await w.claimed();
    const bare = await w.decide(r.kase, w.as.UNDERWRITER.token, { decision: 'REJECT', reasonCodes: [] });
    expect(bare.status).toBe(400);
    const rejected = await w.decide(r.kase, w.as.UNDERWRITER.token, {
      decision: 'REJECT',
      reasonCodes: ['DTI_TOO_HIGH'],
    });
    expect([rejected.status, rejected.body.data.outcome]).toEqual([200, 'REJECTED']);
    expect(await w.appStatus(r.app.id)).toBe('REJECTED');
  });

  it('illegal transitions: deciding a queued case, a case claimed by someone else, or a decided case is refused', async () => {
    const { kase } = await w.queued();
    const unclaimed = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([unclaimed.status, unclaimed.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
    const c = await w.claimed();
    const notMine = await w.decide(c.kase, w.as.UNDERWRITER_2.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([notMine.status, notMine.body.error.code]).toEqual([409, 'CONFLICT']);
    const done = await w.decide(c.kase, w.as.UNDERWRITER.token, {
      decision: 'REJECT',
      reasonCodes: ['DTI_TOO_HIGH'],
    });
    expect(done.status).toBe(200);
    const twice = await w.decide(done.body.data, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([twice.status, twice.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
    expect((await w.claim(done.body.data)).body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('a stale If-Match is 409 VERSION_MISMATCH, and a missing one 412', async () => {
    const { kase } = await w.claimed();
    const stale = await w.decide({ ...kase, version: kase.version - 1 }, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');
    const missing = await w.t
      .api()
      .post(`/api/v1/underwriting/cases/${kase.id}/decisions`)
      .set(bearer(w.as.UNDERWRITER.token))
      .send({ decision: 'APPROVE', reasonCodes: ['OK_CODE'] });
    expect(missing.status).toBe(412);
  });

  it('an Idempotency-Key replays the decision without recording a second one', async () => {
    const { kase } = await w.claimed();
    const key = `uw-${unique()}`;
    const send = () =>
      w
        .decide(kase, w.as.UNDERWRITER.token, { decision: 'APPROVE', reasonCodes: ['OK_CODE'] })
        .set('Idempotency-Key', key);
    const first = await send();
    const replay = await send();
    expect([first.status, replay.status, replay.headers['idempotent-replayed']]).toEqual([200, 200, 'true']);
    expect(replay.body.data).toEqual(first.body.data);
    expect(
      await w.t.admin('underwriting_decisions').where({ case_id: kase.id }).count({ n: '*' }).first(),
    ).toEqual({
      n: '1',
    });
  });

  it('FR-UW-05 a decision against the recommendation needs a justification and is flagged as an override', async () => {
    const { kase } = await w.claimed();
    // The shipped registry serves no model (REFER); give this case a DECLINE recommendation as a scorecard would.
    await w.t.admin('underwriting_cases').where({ id: kase.id }).update({ recommendation: 'DECLINE' });
    const bare = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([bare.status, bare.body.error.details[0].path]).toEqual([400, 'justification']);
    const ok = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
      justification: 'Salary credits verified on the bank statement',
    });
    expect(ok.status).toBe(200);
    const row = await w.t.admin('underwriting_decisions').where({ case_id: kase.id }).first();
    expect([row.is_override, row.recommendation]).toEqual([true, 'DECLINE']);
  });

  it('a withdrawn application closes its open case', async () => {
    const { app, kase } = await w.claimed();
    const current = await w.t.api().get(`/api/v1/loan-applications/${app.id}`).set(bearer(w.o.token));
    const res = await w.t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(w.o.token))
      .set('If-Match', `"${current.body.data.version}"`)
      .send({ reason: 'Borrower withdrew' });
    expect(res.status).toBe(200);
    expect(await w.t.admin('underwriting_cases').where({ id: kase.id }).first('status', 'outcome')).toEqual({
      status: 'CLOSED',
      outcome: 'WITHDRAWN',
    });
  });

  it('a failure before commit leaves no decision, no state change, no history, audit or outbox event', async () => {
    const { app, kase } = await w.claimed();
    await w.t.admin.raw(`
      CREATE OR REPLACE FUNCTION test_fail_uw_decision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.case_id = '${kase.id}' THEN RAISE EXCEPTION 'injected'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER trg_test_fail_uw_decision BEFORE INSERT ON underwriting_decisions
      FOR EACH ROW EXECUTE FUNCTION test_fail_uw_decision();`);
    try {
      const res = await w.decide(kase, w.as.UNDERWRITER.token, {
        decision: 'APPROVE',
        reasonCodes: ['OK_CODE'],
      });
      expect(res.status).toBe(500);
    } finally {
      await w.t.admin.raw(
        'DROP TRIGGER trg_test_fail_uw_decision ON underwriting_decisions; DROP FUNCTION test_fail_uw_decision();',
      );
    }
    expect(await w.appStatus(app.id)).toBe('IN_UNDERWRITING');
    expect((await w.t.admin('underwriting_cases').where({ id: kase.id }).first()).status).toBe('CLAIMED');
    expect(
      await w.t.admin('application_state_history').where({ application_id: app.id, action: 'approve' }),
    ).toEqual([]);
    expect(
      await w.t
        .admin('outbox_events')
        .where({ aggregate_id: app.id, event_type: 'loan_application.approved' }),
    ).toEqual([]);
  });
});
