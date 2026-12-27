import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  inr,
  PAN,
} from '../helpers/harness.js';
import { smallPdf } from '../helpers/pdf.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let org;
beforeAll(async () => {
  t = await createTestApp();
  org = await registerOrg(t.api());
});
afterAll(() => t.close());

describe('borrowers', () => {
  it('FR-BOR-01 creates a borrower with masked PII and NFR-SEC-04 stores no plaintext PAN', async () => {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token);
    expect(borrower.panMasked).toBe('XXXXXX234F');
    expect(borrower.pan).toBeUndefined();
    const row = await t.admin('borrowers').where({ id: borrower.id }).first();
    expect(row.pan_enc.includes(Buffer.from(PAN))).toBe(false);
    expect(row.pan_bidx.length).toBe(32);
  });

  it('FR-BOR-02 rejects a duplicate PAN in the same organization with 409 DUPLICATE', async () => {
    const o = await registerOrg(t.api());
    await seedLending(t.api(), o.token);
    const res = await t.api().post('/api/v1/borrowers').set(bearer(o.token)).send({
      type: 'INDIVIDUAL',
      fullName: 'Other Example',
      dateOfBirth: '1991-02-02',
      pan: PAN,
      employmentType: 'SALARIED',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('FR-BOR-03 searches by exact PAN and phone and by name prefix', async () => {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token);
    const byPan = await t.api().post('/api/v1/borrowers/search').set(bearer(o.token)).send({ pan: PAN });
    expect(byPan.body.data.map((b) => b.id)).toEqual([borrower.id]);
    const byPhone = await t
      .api()
      .post('/api/v1/borrowers/search')
      .set(bearer(o.token))
      .send({ phone: '+910000000000' });
    expect(byPhone.body.data).toHaveLength(1);
    const byName = await t.api().get('/api/v1/borrowers?q=asha').set(bearer(o.token));
    expect(byName.body.data).toHaveLength(1);
    const offset = await t.api().get('/api/v1/borrowers?offset=10').set(bearer(o.token));
    expect(offset.status).toBe(400);
  });

  it('NFR-SEC-04 unmasks only for pii:read with unmask=true and audits it', async () => {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token);
    const res = await t.api().get(`/api/v1/borrowers/${borrower.id}?unmask=true`).set(bearer(o.token));
    expect(res.body.data.pan).toBe(PAN);
    expect(res.body.data.phone).toBe('+910000000000');
    const ev = await t.admin('audit_events').where({ organization_id: o.orgId, action: 'pii.unmasked' });
    expect(ev).toHaveLength(1);
  });

  it('FR-BOR-01 updates with If-Match, rejects stale versions, and soft-deletes', async () => {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token);
    const url = `/api/v1/borrowers/${borrower.id}`;
    expect((await t.api().patch(url).set(bearer(o.token)).send({ fullName: 'Asha B Example' })).status).toBe(
      412,
    );
    const ok = await t
      .api()
      .patch(url)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({ fullName: 'Asha B Example' });
    expect(ok.status).toBe(200);
    expect(ok.headers.etag).toBe('"2"');
    expect(
      (await t.api().patch(url).set(bearer(o.token)).set('If-Match', '"1"').send({ fullName: 'X' })).body
        .error.code,
    ).toBe('VERSION_MISMATCH');
    expect((await t.api().delete(url).set(bearer(o.token)).set('If-Match', '"2"')).status).toBe(204);
    expect((await t.api().get(url).set(bearer(o.token))).status).toBe(404);
  });
});

describe('loan applications', () => {
  it('FR-APP-01 creates, retrieves, updates a DRAFT and lists by status', async () => {
    const seed = await seedLending(t.api(), org.token, 'PQRST6789K');
    const app = await createApplication(t.api(), org.token, seed);
    expect(app.status).toBe('DRAFT');
    expect(app.referenceNo).toMatch(/^APP-\d{6}-[0-9A-Z]{8}$/);
    expect(app.allowedActions).toEqual(['submit', 'withdraw']);
    const upd = await t
      .api()
      .patch(`/api/v1/loan-applications/${app.id}`)
      .set(bearer(org.token))
      .set('If-Match', '"1"')
      .send({ amount: inr('60000000') });
    expect(upd.status).toBe(200);
    expect(upd.body.data.amount.amountMinor).toBe('60000000');
    const list = await t.api().get('/api/v1/loan-applications?status=DRAFT').set(bearer(org.token));
    expect(list.body.data.some((a) => a.id === app.id)).toBe(true);
  });

  it('FR-APP-01 rejects an amount outside product bounds with 422', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token);
    const res = await t
      .api()
      .post('/api/v1/loan-applications')
      .set(bearer(o.token))
      .send({
        borrowerId: seed.borrower.id,
        productId: seed.product.id,
        amount: inr('100'),
        tenureMonths: 36,
        purpose: 'x',
      });
    expect(res.status).toBe(422);
  });

  it('FR-APP-02 FR-APP-03 submits then withdraws with history, and rejects illegal transitions with 409', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token);
    const app = await createApplication(t.api(), o.token, seed);
    const base = `/api/v1/loan-applications/${app.id}`;
    const sub = await t
      .api()
      .post(`${base}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    expect(sub.body.data.status).toBe('SUBMITTED');
    expect(sub.body.data.submittedAt).not.toBeNull();
    const again = await t
      .api()
      .post(`${base}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const noReason = await t
      .api()
      .post(`${base}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({});
    expect(noReason.status).toBe(400);
    const wd = await t
      .api()
      .post(`${base}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Borrower changed plans' });
    expect(wd.body.data.status).toBe('WITHDRAWN');
    expect(wd.body.data.allowedActions).toEqual([]);
    const edit = await t.api().patch(base).set(bearer(o.token)).set('If-Match', '"3"').send({ purpose: 'y' });
    expect(edit.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const hist = await t.api().get(`${base}/history`).set(bearer(o.token));
    expect(hist.body.data.map((h) => h.action)).toEqual(['create', 'submit', 'withdraw']);
  });

  it('NFR-FIN-05 locks the organization currency once an application exists', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token);
    await createApplication(t.api(), o.token, seed);
    const cur = await t.api().get('/api/v1/organizations/current').set(bearer(o.token));
    expect(cur.body.data.financialSettingsLocked).toBe(true);
    const res = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(o.token))
      .set('If-Match', `"${cur.body.data.version}"`)
      .send({ currency: 'USD' });
    expect(res.status).toBe(422);
    const rename = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(o.token))
      .set('If-Match', `"${cur.body.data.version}"`)
      .send({ name: 'Renamed Lender' });
    expect(rename.status).toBe(200);
  });

  it('FR-BOR-01 refuses to delete a borrower with an open application', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token);
    await createApplication(t.api(), o.token, seed);
    const res = await t
      .api()
      .delete(`/api/v1/borrowers/${seed.borrower.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"');
    expect(res.status).toBe(422);
  });

  it('FR-PRD-01 rejects a duplicate product code and inverted bounds', async () => {
    const o = await registerOrg(t.api());
    const { product } = await seedLending(t.api(), o.token);
    const dup = await t
      .api()
      .post('/api/v1/loan-products')
      .set(bearer(o.token))
      .send({
        code: product.code,
        name: 'x',
        minAmount: inr('1'),
        maxAmount: inr('2'),
        minTenureMonths: 1,
        maxTenureMonths: 2,
        minAnnualRate: '0.100000',
        maxAnnualRate: '0.200000',
        eligibleBorrowerTypes: ['INDIVIDUAL'],
      });
    expect(dup.status).toBe(409);
    const inv = await t
      .api()
      .patch(`/api/v1/loan-products/${product.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({ minTenureMonths: 100 });
    expect(inv.status).toBe(422);
    const none = await t
      .api()
      .patch(`/api/v1/loan-products/${product.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({ minAmount: inr('0') });
    expect([none.status, none.body.error.message, none.body.error.details]).toEqual([
      422,
      'The minimum amount must be above zero.',
      [{ path: 'minAmount', message: 'must be above zero' }],
    ]);
    const ok = await t
      .api()
      .patch(`/api/v1/loan-products/${product.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({ status: 'INACTIVE' });
    expect(ok.body.data.status).toBe('INACTIVE');
  });
});

describe('documents, calculations and dashboard', () => {
  it('FR-DOC-01 uploads a PDF to GridFS, rejects duplicates and other types, and downloads it', async () => {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token);
    const pdf = smallPdf('statement');
    const up = await t
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', pdf, 'statement.pdf')
      .field('typeHint', 'BANK_STATEMENT');
    expect(up.status).toBe(201);
    expect(up.body.data.status).toBe('UPLOADED');
    expect(up.body.data.contentType).toBe('application/pdf');
    const dup = await t
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', pdf, 'again.pdf');
    expect(dup.status).toBe(409);
    const exe = await t
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', Buffer.from('MZ\x00\x01binary'), 'x.pdf');
    expect(exe.status).toBe(400);
    const dl = await t
      .api()
      .get(`/api/v1/documents/${up.body.data.id}/content`)
      .set(bearer(o.token))
      .buffer(true)
      .parse((res, cb) => {
        /** @type {Buffer[]} */ const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    expect(Buffer.compare(dl.body, pdf)).toBe(0);
    const list = await t.api().get(`/api/v1/borrowers/${borrower.id}/documents`).set(bearer(o.token));
    expect(list.body.data).toHaveLength(1);
  });

  it('FR-FIN-01 returns the G1 golden EMI through the API', async () => {
    const res = await t
      .api()
      .post('/api/v1/calculations/emi')
      .set(bearer(org.token))
      .send({ principal: inr('50000000'), annualRate: '0.145000', tenureMonths: 36 });
    expect(res.body.data.emi.amountMinor).toBe('1721049');
    expect(res.body.data.totalInterest.amountMinor).toBe('11957758');
    expect(res.body.data.schedule).toHaveLength(36);
  });

  it('FR-FIN-02 returns the D1 and D2 golden DTI cases', async () => {
    const d1 = await t
      .api()
      .post('/api/v1/calculations/dti')
      .set(bearer(org.token))
      .send({
        monthlyIncome: inr('5000000'),
        monthlyObligations: inr('1500000'),
        proposedEmi: inr('1721049'),
      });
    expect(d1.body.data).toEqual({ dti: '0.6442', capped: false });
    const d2 = await t
      .api()
      .post('/api/v1/calculations/dti')
      .set(bearer(org.token))
      .send({ monthlyIncome: inr('100'), monthlyObligations: inr('10000000') });
    expect(d2.body.data).toEqual({ dti: '999.9999', capped: true });
    const zero = await t
      .api()
      .post('/api/v1/calculations/dti')
      .set(bearer(org.token))
      .send({ monthlyIncome: inr('0'), monthlyObligations: inr('1') });
    expect(zero.status).toBe(400);
  });

  it('FR-RPT-01 summarizes applications by status and borrower count', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token);
    await createApplication(t.api(), o.token, seed);
    const res = await t.api().get('/api/v1/dashboard/summary').set(bearer(o.token));
    expect(res.body.data.applicationsByStatus).toEqual({ DRAFT: 1 });
    expect(res.body.data.borrowersTotal).toBe(1);
  });

  it('NFR-SEC-06 sets security headers and the health endpoints answer', async () => {
    const h = await t.api().get('/healthz');
    expect(h.body).toEqual({ status: 'ok' });
    expect(h.headers['x-content-type-options']).toBe('nosniff');
    const r = await t.api().get('/readyz');
    expect(r.status).toBe(200);
    expect(r.body.checks).toEqual({ postgres: 'ok', mongo: 'ok', redis: 'ok' });
  });
});
