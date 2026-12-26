// Stale score (finish run, task 2): while an application has an open underwriting case, POST /scores is refused (422),
// so the score a case is decided on stays the application's last one; and the case screen shows the case's own score
// (case.score_id), never just the newest row.
import { randomUUID } from 'node:crypto';
import { bearer } from '../helpers/harness.js';
import { inOrgTx } from '../../src/platform/db.js';
import { createUnderwritingWorld, SCORE } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** @param {string} appId */
const score = (appId) =>
  w.t
    .api()
    .post(`/api/v1/loan-applications/${appId}/scores`)
    .set(bearer(w.as.CREDIT_ANALYST.token))
    .send(SCORE);

/** @param {string} appId */
const scoreRows = (appId) =>
  w.t.admin('credit_scores').where({ application_id: appId }).orderBy('created_at');

describe('POST /loan-applications/{id}/scores while a case is open', () => {
  it('is refused (422) for a queued, claimed or referred case, and writes no score', async () => {
    const queued = await w.queued();
    const claimed = await w.claimed();
    const referred = await w.claimed(w.as.SENIOR_UNDERWRITER);
    const ref = await w.decide(referred.kase, w.as.SENIOR_UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    expect(ref.body.data.status).toBe('PENDING_APPROVAL');
    for (const { app } of [queued, claimed, referred]) {
      const before = (await scoreRows(app.id)).length;
      const res = await score(app.id);
      expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
      expect(res.body.error.message).toMatch(/open underwriting case/);
      expect(await scoreRows(app.id)).toHaveLength(before);
    }
  });

  it('is refused for a NEW case the submission consumer opened before assessment', async () => {
    const app = await w.submitted();
    await inOrgTx(w.t.stores.db, w.o.orgId, async (tx) => {
      const row = await tx('loan_applications').where({ id: app.id }).first();
      await w.t.modules.services.underwriting.ensureCase(tx, w.o.orgId, row, { actorType: 'SYSTEM' });
    });
    const res = await score(app.id);
    expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
  });

  it('still scores an application with no case', async () => {
    const app = await w.submitted();
    expect((await score(app.id)).status).toBe(201);
  });

  it('a score racing the assessment never lands after the case was queued', async () => {
    for (let i = 0; i < 4; i += 1) {
      const app = await w.submitted();
      const [assessed, scored] = await Promise.all([w.assess(app), score(app.id)]);
      expect(assessed.status).toBe(201);
      expect([201, 422]).toContain(scored.status);
      // By id, not created_at: ids are uuidv7 taken at insert, while created_at is the transaction's start time, so
      // an assessment that began first but waited on the application lock carries the older timestamp.
      const rows = await w.t.admin('credit_scores').where({ application_id: app.id }).orderBy('id');
      const kase = await w.t.admin('underwriting_cases').where({ application_id: app.id }).first();
      expect(rows.at(-1)?.id).toBe(kase.score_id);
    }
  });
});

describe('the case screen shows the case’s own score', () => {
  it('is case.score_id, even when a newer score row exists', async () => {
    const { app, kase } = await w.queued();
    const own = await w.t.admin('credit_scores').where({ id: kase.scoreId }).first();
    // A newer row written around the service (an older release, a data fix): the case must not show it.
    await w.t.admin('credit_scores').insert({
      ...own,
      reasons: JSON.stringify(own.reasons),
      shadow: own.shadow && JSON.stringify(own.shadow),
      id: randomUUID(),
      recommendation: own.recommendation === 'APPROVE' ? 'DECLINE' : 'APPROVE',
      created_at: new Date(own.created_at.getTime() + 60_000),
    });
    const res = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.UNDERWRITER.token));
    expect(res.status).toBe(200);
    expect(res.body.data.score).toMatchObject({ id: kase.scoreId, recommendation: own.recommendation });
    const latest = await w.t
      .api()
      .get(`/api/v1/loan-applications/${app.id}/scores?limit=1`)
      .set(bearer(w.as.UNDERWRITER.token));
    expect(latest.body.data[0].id).not.toBe(kase.scoreId);
  });

  it('is null for a case not yet assessed', async () => {
    const app = await w.submitted();
    const kase = await inOrgTx(w.t.stores.db, w.o.orgId, async (tx) => {
      const row = await tx('loan_applications').where({ id: app.id }).first();
      return w.t.modules.services.underwriting.ensureCase(tx, w.o.orgId, row, { actorType: 'SYSTEM' });
    });
    await w.t.admin('credit_scores').insert({
      organization_id: w.o.orgId,
      id: randomUUID(),
      application_id: app.id,
      recommendation: 'REFER',
      flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'],
      reasons: JSON.stringify([]),
      bins: [],
      latency_ms: 1,
      created_by: w.as.CREDIT_ANALYST.userId,
    });
    const res = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.UNDERWRITER.token));
    expect(res.body.data.score).toBeNull();
  });
});
