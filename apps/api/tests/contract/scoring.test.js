// Contract suite: scoring operations (FR-ASM-02, FR-ML-02, FR-ML-03) validate against the OpenAPI document, for the
// REFER path of the shipped registry and the error responses. SYNTHETIC data only.
import { expectContract } from '../helpers/openapi.js';
import { createTestApp, registerOrg, bearer, seedLending, createApplication } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** @param {string} m @param {string} p @param {import('supertest').Response} r */
const c = (m, p, r) => {
  expectContract(m, p, r);
  return r;
};

const body = {
  monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
  bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
};

describe('API contracts: scoring (OpenAPI 3.1, ajv)', () => {
  it('FR-ASM-02 FR-ML-03 scoring operations match their schemas', async () => {
    const org = await registerOrg(t.api());
    const tk = org.token;
    const seed = await seedLending(t.api(), tk, 'CONTR0000Z');
    const draft = await createApplication(t.api(), tk, seed);
    const path = `/api/v1/loan-applications/${draft.id}/scores`;
    c('post', '/loan-applications/{id}/scores', await t.api().post(path).set(bearer(tk)).send(body));
    c('post', '/loan-applications/{id}/scores', await t.api().post(path).set(bearer(tk)).send({}));
    await t
      .api()
      .post(`/api/v1/loan-applications/${draft.id}/actions/submit`)
      .set(bearer(tk))
      .set('If-Match', '"1"')
      .send({});
    const scored = c(
      'post',
      '/loan-applications/{id}/scores',
      await t.api().post(path).set(bearer(tk)).send(body),
    );
    expect(scored.status).toBe(201);
    c('get', '/loan-applications/{id}/scores', await t.api().get(path).set(bearer(tk)));
    c(
      'get',
      '/loan-applications/{id}/scores',
      await t
        .api()
        .get('/api/v1/loan-applications/00000000-0000-7000-8000-000000000000/scores')
        .set(bearer(tk)),
    );
    const drift = c('get', '/models/drift', await t.api().get('/api/v1/models/drift').set(bearer(tk)));
    expect(drift.status).toBe(200);
    c('get', '/models/drift', await t.api().get('/api/v1/models/drift'));
  });
});
