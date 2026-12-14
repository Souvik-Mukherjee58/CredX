// Edge paths per endpoint (quality run 1.5): validation failures, conflicts and money edge cases that the main
// journeys do not reach. Every borrower, PAN and phone here is SYNTHETIC.
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  inr,
  unique,
} from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof seedLending>>} */
let seed;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  seed = await seedLending(t.api(), o.token, 'EDGEA1234F');
});
afterAll(() => t.close());

const pdf = () => Buffer.from(`%PDF-1.4 synthetic ${unique()}\n%%EOF`);
/** @param {string} path */
const post = (path) => t.api().post(`/api/v1${path}`).set(bearer(o.token));
/** @param {string} path */
const get = (path) => t.api().get(`/api/v1${path}`).set(bearer(o.token));

describe('FR-DOC-01 document upload edges', () => {
  it('rejects an empty file, a missing file part and a non-multipart body', async () => {
    const empty = await post(`/borrowers/${seed.borrower.id}/documents`).attach(
      'file',
      Buffer.alloc(0),
      'empty.pdf',
    );
    expect([empty.status, empty.body.error.details[0].path]).toEqual([400, 'file']);
    const noFile = await post(`/borrowers/${seed.borrower.id}/documents`).field('typeHint', 'ITR');
    expect(noFile.status).toBe(400);
    const json = await post(`/borrowers/${seed.borrower.id}/documents`).send({ file: 'x' });
    expect([json.status, json.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('rejects an invalid type hint or application id field', async () => {
    const hint = await post(`/borrowers/${seed.borrower.id}/documents`)
      .field('typeHint', 'PASSPORT')
      .attach('file', pdf(), 'a.pdf');
    expect([hint.status, hint.body.error.details[0].path]).toEqual([400, 'typeHint']);
    const app = await post(`/borrowers/${seed.borrower.id}/documents`)
      .field('applicationId', 'nope')
      .attach('file', pdf(), 'a.pdf');
    expect([app.status, app.body.error.details[0].path]).toEqual([400, 'applicationId']);
  });

  it("links to the borrower's own application, and 404s for another borrower's application", async () => {
    const app = await createApplication(t.api(), o.token, seed);
    const ok = await post(`/borrowers/${seed.borrower.id}/documents`)
      .field('applicationId', app.id)
      .field('typeHint', 'BANK_STATEMENT')
      .attach('file', pdf(), 'linked.pdf');
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ applicationId: app.id, type: 'BANK_STATEMENT' });
    const other = await seedLending(t.api(), o.token, 'EDGEB1234F');
    const foreign = await post(`/borrowers/${other.borrower.id}/documents`)
      .field('applicationId', app.id)
      .attach('file', pdf(), 'x.pdf');
    expect(foreign.status).toBe(404);
    const fetched = await get(`/documents/${ok.body.data.id}`);
    expect([fetched.status, fetched.headers.etag]).toEqual([200, '"1"']);
  });

  it('serves a CSV with a .csv attachment name', async () => {
    const csv = Buffer.from(`date,amount\n2026-11-01,1000\n# ${unique()}\n`);
    const up = await post(`/borrowers/${seed.borrower.id}/documents`).attach('file', csv, 'statement.csv');
    expect(up.status).toBe(201);
    const dl = await get(`/documents/${up.body.data.id}/content`);
    expect([dl.headers['content-type'], dl.headers['content-disposition']]).toEqual([
      'text/csv',
      `attachment; filename="document-${up.body.data.id}.csv"`,
    ]);
  });

  it('404s for an unknown document and its content', async () => {
    const id = '00000000-0000-7000-8000-000000000000';
    expect((await get(`/documents/${id}`)).status).toBe(404);
    expect((await get(`/documents/${id}/content`)).status).toBe(404);
  });
});

describe('FR-BOR-01 borrower edges', () => {
  it('refuses income in another currency (422) and an empty update (400)', async () => {
    const usd = await post('/borrowers').send({
      type: 'INDIVIDUAL',
      fullName: 'Edge Example',
      dateOfBirth: '1991-02-03',
      pan: 'EDGEC1234F',
      employmentType: 'SALARIED',
      declaredMonthlyIncome: { amountMinor: '100', currency: 'USD' },
    });
    expect([usd.status, usd.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const empty = await t
      .api()
      .patch(`/api/v1/borrowers/${seed.borrower.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    expect(empty.status).toBe(400);
  });

  it('updates the phone (re-encrypted and searchable) and all optional fields together', async () => {
    const b = (await get(`/borrowers/${seed.borrower.id}`)).body.data;
    const res = await t
      .api()
      .patch(`/api/v1/borrowers/${b.id}`)
      .set(bearer(o.token))
      .set('If-Match', `"${b.version}"`)
      .send({
        fullName: 'Asha  R   Example',
        dateOfBirth: '1990-01-02',
        phone: '+910000000001',
        employmentType: 'RETIRED',
        declaredMonthlyIncome: inr('0'),
      });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      phoneMasked: 'XXXXXXXX0001',
      employmentType: 'RETIRED',
      declaredMonthlyIncome: inr('0'),
    });
    const found = await post('/borrowers/search').send({ phone: '+910000000001' });
    expect(found.body.data.map((/** @type {{ id: string }} */ x) => x.id)).toEqual([b.id]);
    const byName = await get('/borrowers?q=asha%20r');
    expect(byName.body.data.map((/** @type {{ id: string }} */ x) => x.id)).toContain(b.id);
  });

  it('treats % and _ in a name search as plain characters', async () => {
    const res = await get('/borrowers?q=%25_');
    expect([res.status, res.body.data]).toEqual([200, []]);
  });
});

describe('FR-ORG-02 organization edges', () => {
  it('rejects a stale version (409) and an empty patch (400), and keeps identifiers', async () => {
    const org = (await get('/organizations/current')).body.data;
    const stale = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(o.token))
      .set('If-Match', `"${org.version + 5}"`)
      .send({ name: 'X' });
    expect([stale.status, stale.body.error.code]).toEqual([409, 'VERSION_MISMATCH']);
    const empty = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(o.token))
      .set('If-Match', `"${org.version}"`)
      .send({});
    expect(empty.status).toBe(400);
    const ids = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(o.token))
      .set('If-Match', `"${org.version}"`)
      .send({
        legalName: 'Example Lender Private Limited',
        registrationIdentifiers: { cin: 'SYNTHETIC-0001' },
      });
    expect(ids.body.data).toMatchObject({
      legalName: 'Example Lender Private Limited',
      registrationIdentifiers: { cin: 'SYNTHETIC-0001' },
    });
  });
});

describe('NFR-FIN-01 money edge cases through the API', () => {
  /** @param {Record<string, unknown>} body */
  const emi = (body) => post('/calculations/emi').send(body);

  it('a zero rate splits the principal evenly and the schedule sums to the principal to the paisa', async () => {
    const res = await emi({ principal: inr('100000'), annualRate: '0.000000', tenureMonths: 3 });
    expect(res.status).toBe(200);
    const { schedule, totalInterest, totalPayable } = res.body.data;
    expect(totalInterest).toEqual(inr('0'));
    expect(totalPayable).toEqual(inr('100000'));
    const principalSum = schedule.reduce(
      (/** @type {bigint} */ s, /** @type {{ principal: { amountMinor: string } }} */ r) =>
        s + BigInt(r.principal.amountMinor),
      0n,
    );
    expect(principalSum).toBe(100000n);
    expect(schedule.at(-1).closingBalance).toEqual(inr('0'));
  });

  it('accepts the largest 18-digit principal over one month, and refuses zero and 19 digits', async () => {
    const max = await emi({ principal: inr('999999999999999999'), annualRate: '0.120000', tenureMonths: 1 });
    expect(max.status).toBe(200);
    expect(BigInt(max.body.data.totalPayable.amountMinor)).toBeGreaterThan(999999999999999999n);
    expect((await emi({ principal: inr('0'), annualRate: '0.100000', tenureMonths: 12 })).status).toBe(400);
    expect(
      (await emi({ principal: inr('1000000000000000000'), annualRate: '0.100000', tenureMonths: 12 })).status,
    ).toBe(400);
    expect((await emi({ principal: inr('100'), annualRate: '0.1', tenureMonths: 12 })).status).toBe(400);
  });

  it('DTI refuses zero income (400) and mixed currencies (422), and treats no EMI as zero', async () => {
    const zero = await post('/calculations/dti').send({
      monthlyIncome: inr('0'),
      monthlyObligations: inr('0'),
    });
    expect(zero.status).toBe(400);
    const mixed = await post('/calculations/dti').send({
      monthlyIncome: inr('100'),
      monthlyObligations: { amountMinor: '1', currency: 'USD' },
    });
    expect(mixed.status).toBe(422);
    const plain = await post('/calculations/dti').send({
      monthlyIncome: inr('100000'),
      monthlyObligations: inr('25000'),
    });
    expect(plain.body.data).toMatchObject({ dti: '0.2500', capped: false });
  });

  it('application amounts at the product bounds pass and one paisa outside fails', async () => {
    const body = (/** @type {string} */ amountMinor) => ({
      borrowerId: seed.borrower.id,
      productId: seed.product.id,
      amount: inr(amountMinor),
      tenureMonths: 12,
      purpose: 'Bounds check',
    });
    expect((await post('/loan-applications').send(body('1000000'))).status).toBe(201);
    expect((await post('/loan-applications').send(body('100000000'))).status).toBe(201);
    expect((await post('/loan-applications').send(body('999999'))).status).toBe(422);
    expect((await post('/loan-applications').send(body('100000001'))).status).toBe(422);
    const usd = { ...body('1000000'), amount: { amountMinor: '1000000', currency: 'USD' } };
    expect((await post('/loan-applications').send(usd)).status).toBe(422);
  });
});
