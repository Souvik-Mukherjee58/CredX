// Cursor pagination (08 "Pagination", quality run 2.7): every list rejects a tampered cursor with 400, and paging
// with limit 1 visits every row exactly once in a stable order, even when rows share a creation time.
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  createAdminDb,
} from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof seedLending>>} */
let seed;
/** @type {{ id: string }} */
let app;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  seed = await seedLending(t.api(), o.token, 'PAGEA1234F');
  for (let i = 0; i < 4; i += 1) app = await createApplication(t.api(), o.token, seed);
});
afterAll(() => t.close());

const b64 = (/** @type {unknown} */ v) => Buffer.from(JSON.stringify(v)).toString('base64url');

describe('08 cursor pagination', () => {
  /** Every list route that takes a cursor, with the URL to call. */
  const lists = () => [
    '/borrowers',
    '/loan-products',
    '/loan-applications',
    '/users',
    `/borrowers/${seed.borrower.id}/documents`,
    `/loan-applications/${app.id}/history`,
    `/loan-applications/${app.id}/scores`,
    '/underwriting/cases',
    '/underwriting/assignees',
  ];

  it('every cursor list route is in this test (no list is missed)', () => {
    const withCursor = t.routes
      .filter((r) => r.method === 'get' && r.schemas?.query && 'cursor' in (r.schemas.query.shape ?? {}))
      .map((r) => r.path)
      .sort();
    expect(withCursor).toEqual(
      [
        '/borrowers',
        '/borrowers/{id}/documents',
        '/loan-applications',
        '/loan-applications/{id}/history',
        '/loan-applications/{id}/scores',
        '/loan-products',
        '/underwriting/assignees',
        '/underwriting/cases',
        '/users',
      ].sort(),
    );
  });

  const ID = '00000000-0000-7000-8000-000000000000';
  const DATE = '2026-01-01T00:00:00.000Z';
  /** History and the underwriting queue sort ascending ('createdAt'); every other list newest first,
   * but for the assignees, by name, which refuse every date cursor. @param {string} path */
  const sortOf = (path) =>
    path.endsWith('/history') || path === '/underwriting/cases' ? 'createdAt' : '-createdAt';
  const otherSort = (/** @type {string} */ path) =>
    sortOf(path) === 'createdAt' ? '-createdAt' : 'createdAt';

  it.each([
    ['not base64 JSON', () => 'not-a-cursor!!'],
    ['JSON but not an array', () => b64({ createdAt: DATE })],
    ['a bad date', (/** @type {string} */ path) => b64(['yesterday', ID, sortOf(path)])],
    [
      'a cursor made for the other sort order',
      (/** @type {string} */ path) => b64([DATE, ID, otherSort(path)]),
    ],
    ['an id that is not a string', (/** @type {string} */ path) => b64([DATE, 42, sortOf(path)])],
    ['over 200 characters', () => 'a'.repeat(201)],
    // G2-F-01: values JavaScript accepts but PostgreSQL rejects must be 400, not 500.
    ['a number as the date', (/** @type {string} */ path) => b64(['1', ID, sortOf(path)])],
    [
      'a date that rolls over (Feb 30)',
      (/** @type {string} */ path) => b64(['2026-02-30T00:00:00.000Z', ID, sortOf(path)]),
    ],
    [
      'a date without the exact ISO form',
      (/** @type {string} */ path) => b64(['2026-01-01', ID, sortOf(path)]),
    ],
    ['an id that is not a UUID', (/** @type {string} */ path) => b64([DATE, 'x', sortOf(path)])],
    // R2-F-01: every ISO form JavaScript writes but PostgreSQL rejects.
    ...[
      '0000-01-01T00:00:00.000Z',
      '-000001-01-01T00:00:00.000Z',
      '+010000-01-01T00:00:00.000Z',
      '+275760-09-13T00:00:00.000Z',
      '1969-12-31T23:59:59.999Z',
      '2026-01-01T00:00:00Z',
      '2026-01-01T00:00:00.000+00:00',
    ].map(
      (d) =>
        /** @type {[string, (path: string) => string]} */ ([
          `the timestamp ${d}`,
          (path) => b64([d, ID, sortOf(path)]),
        ]),
    ),
  ])('a tampered cursor (%s) is 400 on every list', async (_name, make) => {
    for (const path of lists()) {
      const res = await t
        .api()
        .get(`/api/v1${path}?cursor=${encodeURIComponent(make(path))}`)
        .set(bearer(o.token));
      expect({ path, status: res.status, code: res.body.error?.code }).toEqual({
        path,
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    }
  });

  it('a well-formed cursor for the right sort is accepted on every list', async () => {
    for (const path of lists()) {
      const last = path === '/underwriting/assignees' ? ['Asha', ID, 'fullName'] : [DATE, ID, sortOf(path)];
      const res = await t
        .api()
        .get(`/api/v1${path}?cursor=${b64(last)}`)
        .set(bearer(o.token));
      expect({ path, status: res.status }).toEqual({ path, status: 200 });
    }
  });

  it('paging with limit 1 visits every application once, newest first, even with equal creation times', async () => {
    await t
      .admin('loan_applications')
      .where({ organization_id: o.orgId })
      .update({ created_at: new Date('2026-12-01T00:00:00.000Z') });
    const all = (await t.api().get('/api/v1/loan-applications?limit=100').set(bearer(o.token))).body.data.map(
      (a) => a.id,
    );
    const seen = [];
    let cursor = '';
    for (let i = 0; i < 20; i += 1) {
      const res = await t
        .api()
        .get(`/api/v1/loan-applications?limit=1${cursor ? `&cursor=${cursor}` : ''}`)
        .set(bearer(o.token));
      expect(res.status).toBe(200);
      seen.push(...res.body.data.map((/** @type {{ id: string }} */ a) => a.id));
      cursor = res.body.meta.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(4);
  });

  it('paging the scores of an application with limit 1 visits each once, newest first, with equal times', async () => {
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    const body = {
      monthlyObligations: { amountMinor: '100000', currency: 'INR' },
      bureau: { historyMonths: 24, delinquencies24m: 0, utilization: '0.2000', inquiries6m: 0 },
    };
    for (let i = 0; i < 3; i += 1)
      expect(
        (await t.api().post(`/api/v1/loan-applications/${app.id}/scores`).set(bearer(o.token)).send(body))
          .status,
      ).toBe(201);
    // credit_scores is append-only for the application role, so the test backdates through the owner connection.
    const owner = createAdminDb();
    try {
      await owner('credit_scores')
        .where({ organization_id: o.orgId, application_id: app.id })
        .update({ created_at: new Date('2026-12-01T00:00:00.000Z') });
    } finally {
      await owner.destroy();
    }
    const path = `/api/v1/loan-applications/${app.id}/scores`;
    const all = (await t.api().get(`${path}?limit=100`).set(bearer(o.token))).body.data.map(
      (/** @type {{ id: string }} */ x) => x.id,
    );
    const seen = [];
    let cursor = '';
    for (let i = 0; i < 10; i += 1) {
      const res = await t
        .api()
        .get(`${path}?limit=1${cursor ? `&cursor=${cursor}` : ''}`)
        .set(bearer(o.token));
      seen.push(...res.body.data.map((/** @type {{ id: string }} */ x) => x.id));
      cursor = res.body.meta.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(3);
  });
});
