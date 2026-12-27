// The proven limit of an API process is its CPU, and the largest part of that is sending statements to PostgreSQL and
// reading the answers, while a connection is held (docs/operations/capacity.md). These budgets pin how many round trips
// the hot paths cost, so the cause cannot come back unseen.
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  inr,
  createApplication,
} from '../helpers/harness.js';
import { createUnderwritingWorld, SCORE } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Round trips (knex query events, including BEGIN and COMMIT) while `fn` runs. @param {() => Promise<unknown>} fn @param {{ stores: { db: import('knex').Knex } }} [on] */
async function roundTrips(fn, on = t) {
  let n = 0;
  const count = () => {
    n += 1;
  };
  on.stores.db.on('query', count);
  try {
    await fn();
  } finally {
    on.stores.db.off('query', count);
  }
  return n;
}

describe('round-trip budgets', () => {
  it('the access check of an authenticated request is one round trip; a list request is four in all', async () => {
    const o = await registerOrg(t.api());
    await t.api().get('/api/v1/loan-applications').set(bearer(o.token)); // warm caches
    const n = await roundTrips(() => t.api().get('/api/v1/loan-applications').set(bearer(o.token)));
    expect(n).toBe(4);
  });

  it('the requests of the credit path stay within their budgets', async () => {
    const w = await createUnderwritingWorld();
    try {
      const token = w.o.token;
      const seed = await seedLending(w.t.api(), token, 'TRIPS1234F');
      const app = await createApplication(w.t.api(), token, seed);
      await createApplication(w.t.api(), token, seed); // the first locks the financial settings, this one finds them locked
      /** One keyed POST at a version. @param {string} path @param {number | null} version @param {object} body */
      const post = (path, version, body) =>
        w.t
          .api()
          .post(`/api/v1${path}`)
          .set({
            ...bearer(token),
            'Idempotency-Key': `trips-${randomUUID()}`,
            ...(version ? { 'If-Match': `"${version}"` } : {}),
          })
          .send(body);
      /** @type {Record<string, number>} */
      const spent = {};
      /** @param {string} name @param {() => import('supertest').Test} send */
      const measure = async (name, send) => {
        /** @type {import('supertest').Response | undefined} */
        let res;
        spent[name] = await roundTrips(async () => {
          res = await send();
        }, w.t);
        expect({ name, ok: res?.ok }).toEqual({ name, ok: true });
        return res?.body.data;
      };
      const draft = {
        borrowerId: seed.borrower.id,
        productId: seed.product.id,
        amount: inr('50000000'),
        tenureMonths: 36,
        purpose: 'Round trips',
      };
      await measure('create', () => post('/loan-applications', null, draft));
      await measure('submit', () => post(`/loan-applications/${app.id}/actions/submit`, 1, {}));
      const assessed = await measure('assess', () =>
        post(`/loan-applications/${app.id}/assessment`, 2, SCORE),
      );
      const cases = `/underwriting/cases/${assessed.case.id}`;
      await measure('queue', () => w.t.api().get('/api/v1/underwriting/cases').set(bearer(token)));
      const claimed = await measure('claim', () => post(`${cases}/claim`, assessed.case.version, {}));
      await measure('decide', () =>
        post(`${cases}/decisions`, claimed.version, { decision: 'APPROVE', reasonCodes: ['WITHIN_POLICY'] }),
      );
      const budgets = { create: 10, submit: 13, assess: 35, queue: 5, claim: 12, decide: 18 };
      const over = Object.entries(budgets).filter(([name, most]) => spent[name] > most);
      expect({ spent, over }).toEqual({ spent, over: [] });
    } finally {
      await w.t.close();
    }
  });
});
