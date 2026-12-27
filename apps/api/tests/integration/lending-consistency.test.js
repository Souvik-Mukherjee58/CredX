// Records that must stay consistent when two requests meet: a borrower and its applications, and the one currency of an
// organization.
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  inr,
  unique,
  PASSWORD,
} from '../helpers/harness.js';
import { lockWaiter } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

/** @param {Awaited<ReturnType<typeof seedLending>>} seed */
const draft = (seed) => ({
  borrowerId: seed.borrower.id,
  productId: seed.product.id,
  amount: inr('50000000'),
  tenureMonths: 36,
  purpose: 'Race',
});

describe('deleting a borrower while an application is created for them', () => {
  it('the application that comes second is refused, never left with a deleted borrower', async () => {
    const seed = await seedLending(t.api(), o.token, 'RACEB1234F');
    // The delete has passed its check for open applications and waits to write its audit event.
    const hold = await t.admin.transaction();
    await hold('audit_chain_heads').where({ chain_key: o.orgId }).forUpdate();
    const removal = t
      .api()
      .delete(`/api/v1/borrowers/${seed.borrower.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .then((r) => r);
    await lockWaiter(t.admin, ['transactionid', 'tuple']);
    const creation = t
      .api()
      .post('/api/v1/loan-applications')
      .set(bearer(o.token))
      .send(draft(seed))
      .then((r) => r);
    await lockWaiter(t.admin, ['transactionid', 'tuple'], 2);
    await hold.commit();
    expect([(await removal).status, (await creation).status]).toEqual([204, 404]);
    expect(await t.admin('loan_applications').where({ borrower_id: seed.borrower.id })).toEqual([]);
  });

  it('whichever comes first, exactly one of the two succeeds', async () => {
    for (let i = 0; i < 10; i += 1) {
      const seed = await seedLending(t.api(), o.token, `RACEC${1000 + i}F`);
      const [removal, creation] = await Promise.all([
        t.api().delete(`/api/v1/borrowers/${seed.borrower.id}`).set(bearer(o.token)).set('If-Match', '"1"'),
        t.api().post('/api/v1/loan-applications').set(bearer(o.token)).send(draft(seed)),
      ]);
      expect([
        [204, 404],
        [422, 201],
      ]).toContainEqual([removal.status, creation.status]);
    }
  });
});

it('null removes a borrower’s income and an organization’s legal name; leaving them out keeps them', async () => {
  const x = await registerOrg(t.api());
  const { borrower } = await seedLending(t.api(), x.token, 'NULLS1234F');
  const change = async (
    /** @type {string} */ path,
    /** @type {number} */ version,
    /** @type {object} */ body,
  ) => {
    const res = await t
      .api()
      .patch(`/api/v1${path}`)
      .set(bearer(x.token))
      .set('If-Match', `"${version}"`)
      .send(body);
    expect(res.status).toBe(200);
    return res.body.data;
  };
  const income = (await change(`/borrowers/${borrower.id}`, 1, { fullName: 'Kept' })).declaredMonthlyIncome;
  expect(income).toEqual(inr('7500000'));
  const emptied = await change(`/borrowers/${borrower.id}`, 2, { declaredMonthlyIncome: null });
  expect(emptied.declaredMonthlyIncome).toBeNull();

  const org = (await t.api().get('/api/v1/organizations/current').set(bearer(x.token))).body.data;
  const named = await change('/organizations/current', org.version, { legalName: 'Legal Ltd' });
  const renamed = await change('/organizations/current', named.version, { name: 'Other' });
  expect(renamed.legalName).toBe('Legal Ltd');
  const cleared = await change('/organizations/current', renamed.version, { legalName: null });
  expect(cleared.legalName).toBeNull();
});

describe('the currency of an organization', () => {
  /** @param {string} token @param {Record<string, unknown>} body */
  async function changeOrganization(token, body) {
    const { body: current } = await t.api().get('/api/v1/organizations/current').set(bearer(token));
    return t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(token))
      .set('If-Match', `"${current.data.version}"`)
      .send(body);
  }

  it('can change until a loan product or a borrower has amounts in it; the time zone still can', async () => {
    const x = await registerOrg(t.api());
    expect((await changeOrganization(x.token, { currency: 'USD' })).status).toBe(200);
    expect((await changeOrganization(x.token, { currency: 'INR' })).status).toBe(200);
    await seedLending(t.api(), x.token, 'CURRA1234F');
    const refused = await changeOrganization(x.token, { currency: 'USD' });
    expect([refused.status, refused.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    expect((await changeOrganization(x.token, { timeZone: 'Asia/Dubai' })).status).toBe(200);
  });

  it('a borrower alone is enough to fix it', async () => {
    const x = await registerOrg(t.api());
    const created = await t.api().post('/api/v1/borrowers').set(bearer(x.token)).send({
      type: 'INDIVIDUAL',
      fullName: 'Currency Example',
      dateOfBirth: '1990-01-01',
      pan: 'CURRB1234F',
      employmentType: 'SALARIED',
    });
    expect(created.status).toBe(201);
    expect((await changeOrganization(x.token, { currency: 'USD' })).status).toBe(422);
  });
});

describe('the borrower types a product accepts', () => {
  const send = (
    /** @type {'patch' | 'post'} */ verb,
    /** @type {string} */ path,
    /** @type {object} */ body,
  ) => t.api()[verb](`/api/v1${path}`).set(bearer(o.token)).set('If-Match', '"1"').send(body);

  it('are checked when a draft moves to another product', async () => {
    const [seed, other] = [
      await seedLending(t.api(), o.token, 'TYPEA1234F'),
      await seedLending(t.api(), o.token, 'TYPEB1234F'),
    ];
    await send('patch', `/loan-products/${other.product.id}`, { eligibleBorrowerTypes: ['SOLE_PROPRIETOR'] });
    const app = await createApplication(t.api(), o.token, seed);
    const moved = await send('patch', `/loan-applications/${app.id}`, { productId: other.product.id });
    expect([moved.status, moved.body.error?.message]).toEqual([
      422,
      'The borrower type is not eligible for this product.',
    ]);
  });

  it('are checked again at submit, when the product has changed since', async () => {
    const seed = await seedLending(t.api(), o.token, 'TYPEC1234F');
    const app = await createApplication(t.api(), o.token, seed);
    await send('patch', `/loan-products/${seed.product.id}`, { eligibleBorrowerTypes: ['SOLE_PROPRIETOR'] });
    const res = await send('post', `/loan-applications/${app.id}/actions/submit`, {});
    expect([res.status, res.body.error?.message]).toEqual([
      422,
      'The borrower type is not eligible for this product.',
    ]);
    expect(await t.admin('loan_applications').where({ id: app.id }).first('status')).toEqual({
      status: 'DRAFT',
    });
  });
});

describe('saving the organization settings while audited work goes on', () => {
  it('neither waits for the other in a circle', async () => {
    const { borrower } = await seedLending(t.api(), o.token, 'DEADL1234F');
    const get = (/** @type {string} */ path) => t.api().get(`/api/v1${path}`).set(bearer(o.token));
    /** @type {number[]} */
    const statuses = [];
    for (let i = 0; i < 20; i += 1) {
      const { version } = (await get('/organizations/current')).body.data;
      const answers = await Promise.all([
        t
          .api()
          .patch('/api/v1/organizations/current')
          .set(bearer(o.token))
          .set('If-Match', `"${version}"`)
          .send({ name: `Lender ${i}` }),
        ...[1, 2, 3].map(() => get(`/borrowers/${borrower.id}?unmask=true`)),
      ]);
      statuses.push(...answers.map((r) => r.status));
    }
    expect(statuses.filter((s) => s !== 200)).toEqual([]);
  });
});

describe('the currency of an organization', () => {
  it('is one that exists and has two decimals, as every amount is stored and shown', async () => {
    const { version } = (await t.api().get('/api/v1/organizations/current').set(bearer(o.token))).body.data;
    for (const currency of ['JPY', 'KWD', 'ZZZ']) {
      const registered = await t
        .api()
        .post('/api/v1/auth/register-organization')
        .send({
          organization: { name: 'Lender', slug: `c-${unique()}`, currency },
          owner: { fullName: 'Owner', email: `c-${unique()}@example.com`, password: PASSWORD },
        });
      const changed = await t
        .api()
        .patch('/api/v1/organizations/current')
        .set(bearer(o.token))
        .set('If-Match', `"${version}"`)
        .send({ currency });
      expect([currency, registered.status, changed.status]).toEqual([currency, 400, 400]);
    }
  });
});
