// SDE-1 gate journey through the API (engineering-gates.md, G1-1 to G1-7), each response checked against OpenAPI.
import { expectContract } from '../helpers/openapi.js';
import { createTestApp, bearer, inr, unique, PASSWORD } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

it('G1 FR-IAM-01 FR-IAM-02 FR-BOR-01 FR-APP-01 FR-APP-02 register, log in, create, retrieve, update and withdraw', async () => {
  const tag = unique();
  const email = `g1-${tag}@example.com`;
  const step = async (
    /** @type {string} */ m,
    /** @type {string} */ p,
    /** @type {import('supertest').Test} */ req,
    /** @type {number} */ status,
  ) => {
    const res = await req;
    expect({ step: `${m} ${p}`, status: res.status }).toEqual({ step: `${m} ${p}`, status });
    expectContract(m, p, res);
    return res.body.data;
  };
  await step(
    'post',
    '/auth/register-organization',
    t
      .api()
      .post('/api/v1/auth/register-organization')
      .send({
        organization: { name: 'Gate Lender', slug: `gate-${tag}` },
        owner: { fullName: 'Gate Owner', email, password: PASSWORD },
      }),
    201,
  );
  const session = await step(
    'post',
    '/auth/login',
    t.api().post('/api/v1/auth/login').send({ email, password: PASSWORD }),
    200,
  );
  const auth = bearer(session.accessToken);
  const product = await step(
    'post',
    '/loan-products',
    t
      .api()
      .post('/api/v1/loan-products')
      .set(auth)
      .send({
        code: `G${tag}`.toUpperCase(),
        name: 'Gate loan',
        minAmount: inr('100000'),
        maxAmount: inr('100000000'),
        minTenureMonths: 6,
        maxTenureMonths: 60,
        minAnnualRate: '0.100000',
        maxAnnualRate: '0.240000',
        eligibleBorrowerTypes: ['INDIVIDUAL'],
      }),
    201,
  );
  const borrower = await step(
    'post',
    '/borrowers',
    t.api().post('/api/v1/borrowers').set(auth).send({
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      pan: 'ABCDE1234F',
      phone: '+919000000000',
      employmentType: 'SALARIED',
    }),
    201,
  );
  const app = await step(
    'post',
    '/loan-applications',
    t
      .api()
      .post('/api/v1/loan-applications')
      .set(auth)
      .send({
        borrowerId: borrower.id,
        productId: product.id,
        amount: inr('50000000'),
        tenureMonths: 36,
        purpose: 'Gate journey',
      }),
    201,
  );
  const got = await step(
    'get',
    '/loan-applications/{id}',
    t.api().get(`/api/v1/loan-applications/${app.id}`).set(auth),
    200,
  );
  expect(got.referenceNo).toBe(app.referenceNo);
  const updated = await step(
    'patch',
    '/loan-applications/{id}',
    t
      .api()
      .patch(`/api/v1/loan-applications/${app.id}`)
      .set(auth)
      .set('If-Match', '"1"')
      .send({ amount: inr('60000000') }),
    200,
  );
  expect(updated.amount.amountMinor).toBe('60000000');
  const withdrawn = await step(
    'post',
    '/loan-applications/{id}/actions/withdraw',
    t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(auth)
      .set('If-Match', '"2"')
      .send({ reason: 'Gate journey complete' }),
    200,
  );
  expect(withdrawn.status).toBe('WITHDRAWN');
  const chain = await t.stores
    .db('audit_events')
    .where({ organization_id: session.organization.id })
    .orderBy('seq');
  expect(chain.map((/** @type {any} */ e) => e.action)).toEqual([
    'organization.registered',
    'user.login_succeeded',
    'product.created',
    'borrower.created',
    'application.created',
    'application.updated',
    'application.state_changed',
  ]);
});
