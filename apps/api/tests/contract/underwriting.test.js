// Contract suite: underwriting operations (FR-ASM-01, FR-UW-01 to FR-UW-05) validate against the OpenAPI document, on
// the success paths through assessment, claim, decisions and maker-checker, and their error responses. SYNTHETIC data.
import { expectContract } from '../helpers/openapi.js';
import { bearer } from '../helpers/harness.js';
import { createUnderwritingWorld, SCORE } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** @param {string} m @param {string} p @param {import('supertest').Response} r */
const c = (m, p, r) => {
  expectContract(m, p, r);
  return r;
};

describe('API contracts: underwriting (OpenAPI 3.1, ajv)', () => {
  it('FR-ASM-01 FR-UW-01 FR-UW-02 assessment, queue, case detail and claim match their schemas', async () => {
    const app = await w.submitted();
    const path = `/api/v1/loan-applications/${app.id}/assessment`;
    c('post', '/loan-applications/{id}/assessment', await w.assess(app, w.as.UNDERWRITER.token));
    c(
      'post',
      '/loan-applications/{id}/assessment',
      await w.t
        .api()
        .post(path)
        .set(bearer(w.as.CREDIT_ANALYST.token))
        .set('If-Match', `"${app.version}"`)
        .send({}),
    );
    const assessed = c('post', '/loan-applications/{id}/assessment', await w.assess(app));
    const kase = assessed.body.data.case;
    const reader = bearer(w.as.AUDITOR.token);
    c(
      'get',
      '/underwriting/cases',
      await w.t.api().get('/api/v1/underwriting/cases?status=QUEUED').set(reader),
    );
    c(
      'get',
      '/underwriting/cases',
      await w.t.api().get('/api/v1/underwriting/cases?status=nope').set(reader),
    );
    c(
      'get',
      '/underwriting/cases/{id}',
      await w.t.api().get(`/api/v1/underwriting/cases/${kase.id}`).set(reader),
    );
    c(
      'get',
      '/underwriting/cases/{id}',
      await w.t.api().get(`/api/v1/underwriting/cases/${app.id}`).set(reader),
    );
    const claimed = c('post', '/underwriting/cases/{id}/claim', await w.claim(kase));
    c('post', '/underwriting/cases/{id}/claim', await w.claim(kase, w.as.UNDERWRITER_2.token));
    const decision = { decision: 'REFER_TO_CHECKER', reasonCodes: ['ABOVE_LIMIT'] };
    c(
      'post',
      '/underwriting/cases/{id}/decisions',
      await w.decide(claimed.body.data, w.as.UNDERWRITER.token, {}),
    );
    const referred = c(
      'post',
      '/underwriting/cases/{id}/decisions',
      await w.decide(claimed.body.data, w.as.UNDERWRITER.token, decision),
    );
    const pending = referred.body.data;
    const ret = `${pending.id}/checker-return`;
    c(
      'post',
      '/underwriting/cases/{id}/checker-return',
      await w.act(ret, w.as.SENIOR_2.token, pending.version, {}),
    );
    const back = c(
      'post',
      '/underwriting/cases/{id}/checker-return',
      await w.act(ret, w.as.SENIOR_2.token, pending.version, { reason: 'Verify employer' }),
    );
    const again = await w.decide(back.body.data, w.as.UNDERWRITER.token, decision);
    const approve = `${again.body.data.id}/checker-approve`;
    c(
      'post',
      '/underwriting/cases/{id}/checker-approve',
      await w.act(approve, w.as.UNDERWRITER.token, again.body.data.version),
    );
    c(
      'post',
      '/underwriting/cases/{id}/checker-approve',
      await w.act(approve, w.as.SENIOR_2.token, again.body.data.version, {
        reasonCodes: ['CHECKER_CONCURS'],
      }),
    );
    expect(SCORE.bureau.historyMonths).toBe(60);
  });
  it('FR-UW-02 assign and the assignee list match their schemas (task 1)', async () => {
    const { kase } = await w.claimed();
    const senior = w.as.SENIOR_UNDERWRITER.token;
    const list = c(
      'get',
      '/underwriting/assignees',
      await w.t.api().get('/api/v1/underwriting/assignees').set(bearer(senior)),
    );
    expect(list.body.data.length).toBeGreaterThan(0);
    c(
      'get',
      '/underwriting/assignees',
      await w.t.api().get('/api/v1/underwriting/assignees').set(bearer(w.as.UNDERWRITER.token)),
    );
    const path = `${kase.id}/assign`;
    c('post', '/underwriting/cases/{id}/assign', await w.act(path, senior, kase.version, {}));
    c(
      'post',
      '/underwriting/cases/{id}/assign',
      await w.act(path, senior, kase.version, { assigneeId: w.as.AUDITOR.userId }),
    );
    const moved = c(
      'post',
      '/underwriting/cases/{id}/assign',
      await w.act(path, senior, kase.version, { assigneeId: w.as.UNDERWRITER_2.userId }),
    );
    expect(moved.body.data.assigneeId).toBe(w.as.UNDERWRITER_2.userId);
    c(
      'post',
      '/underwriting/cases/{id}/assign',
      await w.act(path, senior, kase.version, { assigneeId: null }),
    );
    c(
      'post',
      '/underwriting/cases/{id}/assign',
      await w.act(path, senior, moved.body.data.version, { assigneeId: null }),
    );
  });
  it('FR-UW-03 a checker conditional approval and conditions met match their schemas (task 4)', async () => {
    const { kase } = await w.claimed(w.as.UNDERWRITER);
    const referred = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    const approved = c(
      'post',
      '/underwriting/cases/{id}/checker-approve',
      await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, referred.body.data.version, {
        conditions: ['Guarantor documents'],
      }),
    );
    expect(approved.body.data.outcome).toBe('CONDITIONALLY_APPROVED');
    const path = `${kase.id}/conditions-met`;
    const v = approved.body.data.version;
    c('post', '/underwriting/cases/{id}/conditions-met', await w.act(path, w.as.UNDERWRITER.token, v, {}));
    c(
      'post',
      '/underwriting/cases/{id}/conditions-met',
      await w.act(path, w.as.AUDITOR.token, v, { reason: 'x' }),
    );
    const met = c(
      'post',
      '/underwriting/cases/{id}/conditions-met',
      await w.act(path, w.as.UNDERWRITER.token, v, { reason: 'Guarantor documents received' }),
    );
    expect(met.body.data.conditionsMetBy).toBe(w.as.UNDERWRITER.userId);
    c(
      'post',
      '/underwriting/cases/{id}/conditions-met',
      await w.act(path, w.as.UNDERWRITER.token, met.body.data.version, { reason: 'again' }),
    );
  });
});
