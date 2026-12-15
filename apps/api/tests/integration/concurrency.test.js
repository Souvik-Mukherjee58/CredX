// FR-APP-04 optimistic concurrency under real parallel requests (quality run 2.2): of N updates sent with the same
// If-Match version, exactly one wins and every other gets 409 VERSION_MISMATCH; the version moves by one.
import { createTestApp, registerOrg, bearer, seedLending, createApplication } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

/** @param {import('supertest').Response[]} results */
const outcome = (results) => ({
  won: results.filter((r) => r.status === 200).length,
  lost: results.filter((r) => r.status === 409 && r.body.error.code === 'VERSION_MISMATCH').length,
});

describe('FR-APP-04 lost races are 409', () => {
  it('loan application: eight parallel PATCHes on version 1, one wins', async () => {
    const seed = await seedLending(t.api(), o.token, 'CONCA1234F');
    const app = await createApplication(t.api(), o.token, seed);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_v, i) =>
        t
          .api()
          .patch(`/api/v1/loan-applications/${app.id}`)
          .set(bearer(o.token))
          .set('If-Match', '"1"')
          .send({ purpose: `Race ${i}` }),
      ),
    );
    expect(outcome(results)).toEqual({ won: 1, lost: 7 });
    const row = await t.stores.db('loan_applications').where({ id: app.id }).first();
    expect(row.version).toBe(2);
  });

  it('loan product: eight parallel PATCHes on version 1, one wins', async () => {
    const seed = await seedLending(t.api(), o.token, 'CONCB1234F');
    const results = await Promise.all(
      Array.from({ length: 8 }, (_v, i) =>
        t
          .api()
          .patch(`/api/v1/loan-products/${seed.product.id}`)
          .set(bearer(o.token))
          .set('If-Match', '"1"')
          .send({ name: `Race ${i}` }),
      ),
    );
    expect(outcome(results)).toEqual({ won: 1, lost: 7 });
    const row = await t.stores.db('loan_products').where({ id: seed.product.id }).first();
    expect(row.version).toBe(2);
  });

  it('submit and withdraw racing on the same version: one transition, one 409', async () => {
    const seed = await seedLending(t.api(), o.token, 'CONCC1234F');
    const app = await createApplication(t.api(), o.token, seed);
    /** @param {string} verb */
    const act = (verb) =>
      t
        .api()
        .post(`/api/v1/loan-applications/${app.id}/actions/${verb}`)
        .set(bearer(o.token))
        .set('If-Match', '"1"')
        .send(verb === 'withdraw' ? { reason: 'Race' } : {});
    const results = await Promise.all([act('submit'), act('withdraw')]);
    expect(outcome(results)).toEqual({ won: 1, lost: 1 });
    const history = await t.stores.db('application_state_history').where({ application_id: app.id });
    expect(history).toHaveLength(2); // create plus exactly one transition
  });
});
