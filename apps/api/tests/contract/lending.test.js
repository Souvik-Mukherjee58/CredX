// Contract suite: every SDE-1 operation's responses (success and errors) validate against the OpenAPI document,
// and every route in the route table exists in the document (path coverage).
import { expectContract } from '../helpers/openapi.js';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  addMember,
  inr,
} from '../helpers/harness.js';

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

describe('API contracts: lending (OpenAPI 3.1, ajv)', () => {
  it('FR-BOR-01 FR-APP-01 FR-DOC-01 lending operations match their schemas', async () => {
    const org = await registerOrg(t.api());
    const tk = org.token;
    const seed = await seedLending(t.api(), tk);
    const b = seed.borrower.id;
    c('get', '/borrowers', await t.api().get('/api/v1/borrowers').set(bearer(tk)));
    c('get', '/borrowers', await t.api().get('/api/v1/borrowers?offset=1').set(bearer(tk)));
    c(
      'post',
      '/borrowers',
      await t.api().post('/api/v1/borrowers').set(bearer(tk)).send({
        type: 'INDIVIDUAL',
        fullName: 'B Example',
        dateOfBirth: '1992-03-04',
        pan: 'LMNOP4321Q',
        employmentType: 'RETIRED',
      }),
    );
    c(
      'post',
      '/borrowers',
      await t.api().post('/api/v1/borrowers').set(bearer(tk)).send({
        type: 'INDIVIDUAL',
        fullName: 'B Example',
        dateOfBirth: '1992-03-04',
        pan: 'LMNOP4321Q',
        employmentType: 'RETIRED',
      }),
    );
    c(
      'post',
      '/borrowers/search',
      await t.api().post('/api/v1/borrowers/search').set(bearer(tk)).send({ pan: 'ABCDE1234F' }),
    );
    c('get', '/borrowers/{id}', await t.api().get(`/api/v1/borrowers/${b}?unmask=true`).set(bearer(tk)));
    c(
      'get',
      '/borrowers/{id}',
      await t.api().get('/api/v1/borrowers/00000000-0000-7000-8000-000000000000').set(bearer(tk)),
    );
    c(
      'patch',
      '/borrowers/{id}',
      await t
        .api()
        .patch(`/api/v1/borrowers/${b}`)
        .set(bearer(tk))
        .set('If-Match', '"1"')
        .send({ employmentType: 'SELF_EMPLOYED' }),
    );
    c(
      'patch',
      '/borrowers/{id}',
      await t
        .api()
        .patch(`/api/v1/borrowers/${b}`)
        .set(bearer(tk))
        .set('If-Match', '"1"')
        .send({ employmentType: 'OTHER' }),
    );
    c('get', '/loan-products', await t.api().get('/api/v1/loan-products?status=ACTIVE').set(bearer(tk)));
    c(
      'post',
      '/loan-products',
      await t
        .api()
        .post('/api/v1/loan-products')
        .set(bearer(tk))
        .send({
          code: seed.product.code,
          name: 'x',
          minAmount: inr('1'),
          maxAmount: inr('2'),
          minTenureMonths: 1,
          maxTenureMonths: 2,
          minAnnualRate: '0.100000',
          maxAnnualRate: '0.200000',
          eligibleBorrowerTypes: ['INDIVIDUAL'],
        }),
    );
    c(
      'patch',
      '/loan-products/{id}',
      await t
        .api()
        .patch(`/api/v1/loan-products/${seed.product.id}`)
        .set(bearer(tk))
        .set('If-Match', '"1"')
        .send({ description: 'Unsecured personal loan' }),
    );
    const app = await createApplication(t.api(), tk, seed);
    const a = `/api/v1/loan-applications/${app.id}`;
    c(
      'post',
      '/loan-applications',
      await t
        .api()
        .post('/api/v1/loan-applications')
        .set(bearer(tk))
        .send({
          borrowerId: b,
          productId: seed.product.id,
          amount: inr('50000000'),
          tenureMonths: 36,
          purpose: 'Contract',
        }),
    );
    c(
      'post',
      '/loan-applications',
      await t
        .api()
        .post('/api/v1/loan-applications')
        .set(bearer(tk))
        .send({
          borrowerId: b,
          productId: seed.product.id,
          amount: inr('5'),
          tenureMonths: 36,
          purpose: 'Contract',
        }),
    );
    c(
      'get',
      '/loan-applications',
      await t.api().get('/api/v1/loan-applications?status=DRAFT,SUBMITTED&limit=1').set(bearer(tk)),
    );
    c('get', '/loan-applications/{id}', await t.api().get(a).set(bearer(tk)));
    c(
      'patch',
      '/loan-applications/{id}',
      await t.api().patch(a).set(bearer(tk)).set('If-Match', '"1"').send({ tenureMonths: 24 }),
    );
    c(
      'post',
      '/loan-applications/{id}/actions/submit',
      await t.api().post(`${a}/actions/submit`).set(bearer(tk)).set('If-Match', '"2"').send({}),
    );
    c(
      'post',
      '/loan-applications/{id}/actions/submit',
      await t.api().post(`${a}/actions/submit`).set(bearer(tk)).set('If-Match', '"3"').send({}),
    );
    c(
      'post',
      '/loan-applications/{id}/actions/withdraw',
      await t
        .api()
        .post(`${a}/actions/withdraw`)
        .set(bearer(tk))
        .set('If-Match', '"3"')
        .send({ reason: 'No longer needed' }),
    );
    c(
      'post',
      '/loan-applications/{id}/actions/withdraw',
      await t.api().post(`${a}/actions/withdraw`).set(bearer(tk)).send({ reason: 'x' }),
    );
    c('get', '/loan-applications/{id}/history', await t.api().get(`${a}/history?limit=2`).set(bearer(tk)));
    const up = c(
      'post',
      '/borrowers/{id}/documents',
      await t
        .api()
        .post(`/api/v1/borrowers/${b}/documents`)
        .set(bearer(tk))
        .attach('file', Buffer.from('date,amount\n2026-01-01,100\n'), 'statement.csv'),
    );
    c(
      'post',
      '/borrowers/{id}/documents',
      await t
        .api()
        .post(`/api/v1/borrowers/${b}/documents`)
        .set(bearer(tk))
        .attach('file', Buffer.from('plain'), 'x.txt'),
    );
    c(
      'get',
      '/borrowers/{id}/documents',
      await t.api().get(`/api/v1/borrowers/${b}/documents`).set(bearer(tk)),
    );
    c('get', '/documents/{id}', await t.api().get(`/api/v1/documents/${up.body.data.id}`).set(bearer(tk)));
    const content = await t.api().get(`/api/v1/documents/${up.body.data.id}/content`).set(bearer(tk));
    expect(content.status).toBe(200);
    c(
      'post',
      '/calculations/emi',
      await t
        .api()
        .post('/api/v1/calculations/emi')
        .set(bearer(tk))
        .send({ principal: inr('25000000'), annualRate: '0.240000', tenureMonths: 6 }),
    );
    c(
      'post',
      '/calculations/emi',
      await t
        .api()
        .post('/api/v1/calculations/emi')
        .set(bearer(tk))
        .send({ principal: inr('1'), annualRate: '24%', tenureMonths: 6 }),
    );
    c(
      'post',
      '/calculations/dti',
      await t
        .api()
        .post('/api/v1/calculations/dti')
        .set(bearer(tk))
        .send({ monthlyIncome: inr('100000'), monthlyObligations: inr('99999996') }),
    );
    c('get', '/dashboard/summary', await t.api().get('/api/v1/dashboard/summary').set(bearer(tk)));
    c('get', '/audit-events/verify', await t.api().get('/api/v1/audit-events/verify').set(bearer(tk)));
    const auditor = await addMember(t.api(), tk, 'AUDITOR');
    c(
      'post',
      '/calculations/dti',
      await t.api().post('/api/v1/calculations/dti').set(bearer(auditor.token)).send({}),
    );
    c(
      'delete',
      '/borrowers/{id}',
      await t.api().delete(`/api/v1/borrowers/${b}`).set(bearer(tk)).set('If-Match', '"2"'),
    );
  });
});
