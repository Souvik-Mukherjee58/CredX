// Task 8 (performance): the proven bottleneck is connections held across sequential round trips while the event loop
// is busy. These budgets pin how many PostgreSQL round trips the hot paths cost, so a regression shows up here.
import { createTestApp, registerOrg, bearer, seedLending, inr } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Round trips (knex query events, including BEGIN and COMMIT) while `fn` runs. @param {() => Promise<unknown>} fn */
async function roundTrips(fn) {
  let n = 0;
  const count = () => {
    n += 1;
  };
  t.stores.db.on('query', count);
  try {
    await fn();
  } finally {
    t.stores.db.off('query', count);
  }
  return n;
}

describe('task 8: round-trip budgets', () => {
  it('the access check of an authenticated request is one round trip; a list request is five in all', async () => {
    const o = await registerOrg(t.api());
    await t.api().get('/api/v1/loan-applications').set(bearer(o.token)); // warm caches
    const n = await roundTrips(() => t.api().get('/api/v1/loan-applications').set(bearer(o.token)));
    expect(n).toBe(5);
  });

  it('creating an application costs at most 15 round trips', async () => {
    const o = await registerOrg(t.api());
    const seed = await seedLending(t.api(), o.token, 'TRIPS1234F');
    const body = {
      borrowerId: seed.borrower.id,
      productId: seed.product.id,
      amount: inr('50000000'),
      tenureMonths: 36,
      purpose: 'Round trips',
    };
    const n = await roundTrips(() =>
      t.api().post('/api/v1/loan-applications').set(bearer(o.token)).send(body),
    );
    expect(n).toBeLessThanOrEqual(15);
  });
});
