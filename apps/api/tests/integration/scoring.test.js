// FR-ASM-02, FR-ML-01 to FR-ML-04 (ADR-0019): scoring end to end against real stores. Every borrower, application
// and bureau field is SYNTHETIC. The shipped registry serves no model (1.1.0 is a CANDIDATE in shadow), so the
// default app answers REFER; a temporary registry marks 1.1.0 APPROVED to test the served path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  addMember,
  unique,
} from '../helpers/harness.js';
import { MODEL_DIR, loadModels } from '../../src/modules/scoring/index.js';
import { createScoringService } from '../../src/modules/scoring/scoring.service.js';
import { runWithContext } from '../../src/platform/context.js';

const shipped = JSON.parse(fs.readFileSync(path.join(MODEL_DIR, 'registry.json'), 'utf8'));
const entry = shipped.models.find((/** @type {{ version: string }} */ m) => m.version === '1.1.0');

/** A model dir where 1.1.0 is APPROVED and active (test only); `tamper` changes one byte of the model. */
function modelDir(tamper = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credx-models-'));
  fs.mkdirSync(path.join(dir, 'credx-pd-scorecard'));
  const text = fs.readFileSync(path.join(MODEL_DIR, entry.file), 'utf8');
  fs.writeFileSync(
    path.join(dir, entry.file),
    tamper ? text.replace('"threshold": 0.15', '"threshold": 0.16') : text,
  );
  const reg = {
    name: shipped.name,
    active: '1.1.0',
    previous: null,
    shadow: null,
    models: [{ ...entry, status: 'APPROVED' }],
  };
  fs.writeFileSync(path.join(dir, 'registry.json'), JSON.stringify(reg));
  return dir;
}

const scoreBody = (/** @type {Record<string, unknown>} */ bureau = {}) => ({
  monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
  bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1, ...bureau },
});

/** @param {Awaited<ReturnType<typeof createTestApp>>} t @param {string} token @param {string} pan */
async function submitted(t, token, pan) {
  const seed = await seedLending(t.api(), token, pan);
  const app = await createApplication(t.api(), token, seed);
  const res = await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set(bearer(token))
    .set('If-Match', '"1"')
    .send({});
  if (res.status !== 200) throw new Error(`submit ${res.status}`);
  return { app, seed };
}

/** @param {Awaited<ReturnType<typeof createTestApp>>} t @param {string} token @param {string} id */
const score = (t, token, id, body = scoreBody()) =>
  t.api().post(`/api/v1/loan-applications/${id}/scores`).set(bearer(token)).send(body);

describe('FR-ASM-02 scoring with the shipped registry (no model serves)', () => {
  /** @type {Awaited<ReturnType<typeof createTestApp>>} */
  let t;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('answers REFER with POLICY_ONLY and NO_ACTIVE_MODEL, and records the shadow candidate', async () => {
    const o = await registerOrg(t.api());
    const { app } = await submitted(t, o.token, 'SCORA0000Z');
    const res = await score(t, o.token, app.id);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      applicationId: app.id,
      model: null,
      pd: null,
      score: null,
      recommendation: 'REFER',
      flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'],
      reasons: [],
    });
    expect(res.body.data).not.toHaveProperty('shadow');
    const row = await t.admin('credit_scores').where({ id: res.body.data.id }).first();
    expect(row.shadow.version).toBe('1.1.0');
    expect(row.shadow.pd).toBeGreaterThan(0);
    expect(['APPROVE', 'DECLINE']).toContain(row.shadow.recommendation);
    const drift = await t.api().get('/api/v1/models/drift').set(bearer(o.token));
    expect(drift.status).toBe(200);
    expect(drift.body.data.map((/** @type {any} */ d) => [d.role, d.version, d.sample])).toEqual([
      ['shadow', '1.1.0', 1],
    ]);
    expect(drift.body.data[0].features.map((/** @type {any} */ f) => f.feature)).toEqual([
      'dti',
      'utilization',
      'delinquencies_24m',
      'inquiries_6m',
      'log_income',
      'employment_type',
    ]);
  });

  it('refuses what cannot be scored: a DRAFT, a foreign currency, a borrower with no income, unknown fields', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token, 'SCORB0000Z');
    const draft = await createApplication(t.api(), o.token, seed);
    const refusal = async (/** @type {import('supertest').Response} */ r) => [r.status, r.body.error.code];
    expect(await refusal(await score(t, o.token, draft.id))).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const { app } = await submitted(t, o.token, 'SCORC0000Z');
    const usd = { ...scoreBody(), monthlyObligations: { amountMinor: '1', currency: 'USD' } };
    expect(await refusal(await score(t, o.token, app.id, usd))).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    expect(
      await refusal(await score(t, o.token, app.id, { ...scoreBody(), organizationId: o.orgId })),
    ).toEqual([400, 'VALIDATION_FAILED']);
    expect(await refusal(await score(t, o.token, app.id, scoreBody({ utilization: '0.35000' })))).toEqual([
      400,
      'VALIDATION_FAILED',
    ]);
    await t
      .admin('borrowers')
      .where({ id: seed.borrower.id })
      .update({ declared_monthly_income_minor: null });
    const second = await createApplication(t.api(), o.token, seed);
    await t
      .api()
      .post(`/api/v1/loan-applications/${second.id}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    const noIncome = await score(t, o.token, second.id);
    expect([noIncome.status, noIncome.body.error.message]).toEqual([
      422,
      'The borrower has no declared monthly income.',
    ]);
  });

  it('refers a borrower without any income to a person, whatever model serves', async () => {
    const served = await createTestApp({ MODEL_DIR: modelDir() });
    for (const app of [t, served]) {
      const o = await registerOrg(app.api());
      const { app: loan, seed } = await submitted(app, o.token, 'SCORZ0000Z');
      await app
        .api()
        .patch(`/api/v1/borrowers/${seed.borrower.id}`)
        .set({ ...bearer(o.token), 'If-Match': '"1"' })
        .send({ employmentType: 'UNEMPLOYED', declaredMonthlyIncome: { amountMinor: '0', currency: 'INR' } })
        .expect(200);
      const { data } = (await score(app, o.token, loan.id).expect(201)).body;
      expect([data.recommendation, data.flags, data.model, data.pd]).toEqual([
        'REFER',
        ['POLICY_ONLY', 'DTI_UNDEFINED'],
        null,
        null,
      ]);
    }
    await served.close();
  });

  it('tenant isolation: another organization can neither score nor read the scores (404), and its drift is its own', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const { app } = await submitted(t, a.token, 'SCORD0000Z');
    expect((await score(t, a.token, app.id)).status).toBe(201);
    expect((await score(t, b.token, app.id)).status).toBe(404);
    expect(
      (await t.api().get(`/api/v1/loan-applications/${app.id}/scores`).set(bearer(b.token))).status,
    ).toBe(404);
    const drift = await t.api().get('/api/v1/models/drift').set(bearer(b.token));
    expect(drift.body.data[0].sample).toBe(0);
    const list = await t.api().get(`/api/v1/loan-applications/${app.id}/scores`).set(bearer(a.token));
    expect([list.status, list.body.data.length]).toEqual([200, 1]);
  });

  it('roles: an auditor reads scores and drift but cannot score; an underwriter cannot read drift', async () => {
    const o = await registerOrg(t.api());
    const { app } = await submitted(t, o.token, 'SCORE0000Z');
    const auditor = await addMember(t.api(), o.token, 'AUDITOR');
    const underwriter = await addMember(t.api(), o.token, 'UNDERWRITER');
    expect((await score(t, auditor.token, app.id)).status).toBe(403);
    expect(
      (await t.api().get(`/api/v1/loan-applications/${app.id}/scores`).set(bearer(auditor.token))).status,
    ).toBe(200);
    expect((await t.api().get('/api/v1/models/drift').set(bearer(auditor.token))).status).toBe(200);
    expect((await t.api().get('/api/v1/models/drift').set(bearer(underwriter.token))).status).toBe(403);
  });

  it('an Idempotency-Key replays the same score instead of writing a second one', async () => {
    const o = await registerOrg(t.api());
    const { app } = await submitted(t, o.token, 'SCORF0000Z');
    const key = `key-${unique()}`;
    const send = () =>
      t
        .api()
        .post(`/api/v1/loan-applications/${app.id}/scores`)
        .set(bearer(o.token))
        .set('Idempotency-Key', key)
        .send(scoreBody());
    const first = await send();
    const replay = await send();
    expect([first.status, replay.status, replay.headers['idempotent-replayed']]).toEqual([201, 201, 'true']);
    expect(replay.body.data.id).toBe(first.body.data.id);
    const rows = await t.admin('credit_scores').where({ application_id: app.id }).count({ n: '*' }).first();
    expect(Number(rows?.n)).toBe(1);
  });
});

describe('FR-ML-02 scoring with an APPROVED active model', () => {
  /** @type {Awaited<ReturnType<typeof createTestApp>>} */
  let t;
  beforeAll(async () => {
    t = await createTestApp({ MODEL_DIR: modelDir() });
  });
  afterAll(() => t.close());

  it('returns PD, score, recommendation by the threshold and reason codes, and audits the score', async () => {
    const o = await registerOrg(t.api());
    const { app } = await submitted(t, o.token, 'SCORG0000Z');
    const res = await score(
      t,
      o.token,
      app.id,
      scoreBody({ delinquencies24m: 3, utilization: '1.2000', inquiries6m: 6 }),
    );
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d.model).toEqual({ name: 'credx-pd-scorecard', version: '1.1.0', featureVersion: '1' });
    expect(Number(d.pd)).toBeGreaterThan(0);
    expect(d.recommendation).toBe(Number(d.pd) >= 0.15 ? 'DECLINE' : 'APPROVE');
    expect(d.flags).toEqual([]);
    expect(d.reasons.length).toBeGreaterThan(0);
    expect(d.reasons.length).toBeLessThanOrEqual(5);
    expect(d.reasons.map((/** @type {any} */ r) => r.code)).toContain('RECENT_DELINQUENCIES');
    const events = await t
      .admin('audit_events')
      .where({ organization_id: o.orgId, action: 'application.scored', entity_id: app.id });
    expect(events).toHaveLength(1);
    const drift = await t.api().get('/api/v1/models/drift').set(bearer(o.token));
    expect(drift.body.data.map((/** @type {any} */ x) => [x.role, x.sample])).toEqual([['active', 1]]);
  });

  it('a scorer slower than its budget degrades to REFER with SCORER_TIMEOUT', async () => {
    const o = await registerOrg(t.api());
    const { app } = await submitted(t, o.token, 'SCORH0000Z');
    const services = t.modules.services;
    const slow = createScoringService({
      db: t.stores.db,
      applications: services.applications,
      borrowers: services.borrowers,
      products: services.products,
      models: loadModels(modelDir(), /** @type {any} */ ({ info: () => undefined, error: () => undefined })),
      budgetMs: 20,
      scorer: async () => new Promise(() => undefined),
    });
    const userId = o.session.user.id;
    const dto = await runWithContext({ requestId: randomUUID(), orgId: o.orgId, userId }, () =>
      slow.scoreApplication(app.id, scoreBody(), { userId }),
    );
    expect([dto.recommendation, dto.flags, dto.model]).toEqual([
      'REFER',
      ['POLICY_ONLY', 'SCORER_TIMEOUT'],
      null,
    ]);
  });
});

describe('FR-ML-04 a tampered model is refused', () => {
  it('the app starts, serves no model and answers REFER with MODEL_INTEGRITY', async () => {
    const t = await createTestApp({ MODEL_DIR: modelDir(true) });
    try {
      const o = await registerOrg(t.api());
      const { app } = await submitted(t, o.token, 'SCORI0000Z');
      const res = await score(t, o.token, app.id);
      expect([res.status, res.body.data.recommendation, res.body.data.flags]).toEqual([
        201,
        'REFER',
        ['POLICY_ONLY', 'MODEL_INTEGRITY'],
      ]);
      expect(t.logs.some((l) => l.includes('model registry refused'))).toBe(true);
    } finally {
      await t.close();
    }
  });
});
