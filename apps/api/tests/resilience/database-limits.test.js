// Time limits on PostgreSQL (A5): a held lock, a slow statement, an exhausted pool, a forgotten transaction and a
// server that never answers each end in 503 with Retry-After. Nothing is written in part, the connection works
// afterwards, and the tenant of the failed request is gone from it.
import net from 'node:net';
import { bearer, createTestApp, inr, registerOrg, seedLending, unique } from '../helpers/harness.js';
import { inTenantTx } from '../../src/platform/db.js';
import { runWithContext } from '../../src/platform/context.js';

const LIMITS = {
  DB_POOL_MAX: '2',
  DB_STATEMENT_TIMEOUT_MS: '600',
  DB_LOCK_TIMEOUT_MS: '200',
  DB_IDLE_TX_TIMEOUT_MS: '400',
  DB_POOL_ACQUIRE_TIMEOUT_MS: '300',
};

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof seedLending>>['product']} */
let product;

beforeAll(async () => {
  t = await createTestApp(LIMITS);
  o = await registerOrg(t.api());
  ({ product } = await seedLending(t.api(), o.token));
  await t.admin.raw(`
    CREATE OR REPLACE FUNCTION test_slow_product() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN PERFORM pg_sleep(2); RETURN NULL; END $$;
    CREATE OR REPLACE TRIGGER test_slow_product AFTER INSERT ON loan_products
      FOR EACH ROW WHEN (NEW.code LIKE 'SLOW-%') EXECUTE FUNCTION test_slow_product();`);
});
afterAll(async () => {
  await t.admin.raw('DROP TRIGGER test_slow_product ON loan_products; DROP FUNCTION test_slow_product();');
  await t.close();
});

/** @param {import('supertest').Response} res */
function expectBusy(res) {
  expect([res.status, res.body.error?.code, res.headers['retry-after']]).toEqual([
    503,
    'SERVICE_UNAVAILABLE',
    '5',
  ]);
  expect(res.text).not.toMatch(/timeout|deadlock|canceling|loan_products/i);
}

/** @param {string} kind */
async function counted(kind) {
  const { text } = await t.api().get('/metrics');
  const line = text.split('\n').find((l) => l.startsWith(`credx_db_timeouts_total{kind="${kind}"}`));
  return Number(line?.split(' ')[1] ?? 0);
}

/** Every idle connection of the pool answers and carries no tenant. */
async function expectCleanPool() {
  const seen = await Promise.all(
    [1, 2].map(() => t.stores.db.raw("select nullif(current_setting('app.org_id', true), '') as org")),
  );
  expect(seen.map((r) => r.rows[0].org)).toEqual([null, null]);
}

const patch = () =>
  t
    .api()
    .patch(`/api/v1/loan-products/${product.id}`)
    .set(bearer(o.token))
    .set('If-Match', `"${product.version}"`)
    .send({ name: 'Renamed' });

const auditCount = async () =>
  Number((await t.admin('audit_events').where({ organization_id: o.orgId }).count('* as n').first())?.n);

describe('database time limits', () => {
  it('a held row lock: 503, nothing written, and the same request succeeds once the lock is gone', async () => {
    const before = [await counted('lock'), await auditCount()];
    const holder = await t.admin.transaction();
    await holder('loan_products').where({ id: product.id }).forUpdate().first();
    expectBusy(await patch());
    await holder.rollback();
    expect((await t.admin('loan_products').where({ id: product.id }).first()).name).toBe('Personal loan');
    expect([await counted('lock'), await auditCount()]).toEqual([before[0] + 1, before[1]]);
    await expectCleanPool();
    expect((await patch()).status).toBe(200);
  });

  it('a slow statement: 503, and the row it had already inserted is rolled back', async () => {
    const before = [await counted('statement'), await auditCount()];
    const code = `SLOW-${unique().toUpperCase()}`;
    const res = await t
      .api()
      .post('/api/v1/loan-products')
      .set(bearer(o.token))
      .send({
        code,
        name: 'Slow',
        minAmount: inr('1000000'),
        maxAmount: inr('100000000'),
        minTenureMonths: 6,
        maxTenureMonths: 60,
        minAnnualRate: '0.100000',
        maxAnnualRate: '0.240000',
        eligibleBorrowerTypes: ['INDIVIDUAL'],
      });
    expectBusy(res);
    expect(await t.admin('loan_products').where({ code })).toEqual([]);
    expect([await counted('statement'), await auditCount()]).toEqual([before[0] + 1, before[1]]);
    await expectCleanPool();
  });

  it('an exhausted pool: 503 within the acquire limit, and it recovers', async () => {
    const before = await counted('pool');
    const held = await Promise.all([t.stores.db.transaction(), t.stores.db.transaction()]);
    const started = Date.now();
    expectBusy(await t.api().get('/api/v1/loan-products').set(bearer(o.token)));
    expect(Date.now() - started).toBeLessThan(5_000);
    await Promise.all(held.map((tx) => tx.rollback()));
    expect((await t.api().get('/api/v1/loan-products').set(bearer(o.token))).status).toBe(200);
    expect(await counted('pool')).toBeGreaterThan(before);
  });

  it('a deadlock ends one side only, counted, and both connections stay usable', async () => {
    const before = await counted('deadlock');
    // Longer than PostgreSQL's one-second deadlock check, so the deadlock is found before the lock limit.
    const wait = (/** @type {import('knex').Knex.Transaction} */ tx, /** @type {number} */ key) =>
      tx.raw('select pg_advisory_xact_lock(?)', [key]);
    const [a, b] = await Promise.all([t.stores.db.transaction(), t.stores.db.transaction()]);
    for (const tx of [a, b])
      await tx.raw("set local lock_timeout = '10s'; set local statement_timeout = '10s'");
    await wait(a, 910_001);
    await wait(b, 910_002);
    const results = await Promise.allSettled([wait(a, 910_002), wait(b, 910_001)]);
    await Promise.all([a.rollback(), b.rollback()]);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await counted('deadlock')).toBe(before + 1);
    await expectCleanPool();
  });

  it('a transaction left idle is ended by the server, and the next request gets a working connection', async () => {
    const lost = await runWithContext({ requestId: 'x', orgId: o.orgId, ip: null, userAgent: null }, () =>
      inTenantTx(t.stores.db, async (tx) => {
        await tx('loan_products').where({ id: product.id }).update({ name: 'Never kept' });
        await new Promise((resolve) => setTimeout(resolve, 900));
        await tx.raw('select 1');
      }).catch((err) => err),
    );
    expect(lost).toBeInstanceOf(Error);
    expect((await t.api().get('/api/v1/loan-products').set(bearer(o.token))).status).toBe(200);
    expect((await t.admin('loan_products').where({ id: product.id }).first()).name).not.toBe('Never kept');
    await expectCleanPool();
  });

  it('a PostgreSQL that accepts connections but never answers is a 503 within the connect limit', async () => {
    /** @type {Set<net.Socket>} */
    const sockets = new Set();
    const silent = net.createServer((s) => {
      sockets.add(s);
      s.on('error', () => s.destroy());
    });
    await new Promise((resolve) => silent.listen(0, '127.0.0.1', () => resolve(undefined)));
    const { port } = /** @type {net.AddressInfo} */ (silent.address());
    const cut = await createTestApp({
      DATABASE_URL: `postgres://credx_app:x@127.0.0.1:${port}/credx_test`,
      DB_CONNECT_TIMEOUT_MS: '200',
    });
    const started = Date.now();
    expectBusy(await cut.api().get('/api/v1/loan-products').set(bearer(o.token)));
    expect(Date.now() - started).toBeLessThan(5_000);
    for (const s of sockets) s.destroy();
    silent.close();
    await cut.close();
  });

  it('the worker has its own limits, and scripts such as migrations and the audit check have none', async () => {
    const { apiDatabaseLimits, workerDatabaseLimits, loadConfig } = await import('../../src/config/index.js');
    const { createDb } = await import('../../src/platform/db.js');
    const config = loadConfig({ ...process.env, WORKER_DB_STATEMENT_TIMEOUT_MS: '45000' });
    const show = async (/** @type {import('knex').Knex} */ db) => {
      const { rows } = await db.raw("select current_setting('statement_timeout') as v");
      await db.destroy();
      return rows[0].v;
    };
    const url = String(process.env.DATABASE_URL);
    expect(await show(createDb(url, 1, apiDatabaseLimits(config)))).toBe('10s');
    expect(await show(createDb(url, 1, workerDatabaseLimits(config)))).toBe('45s');
    expect(await show(createDb(url, 1))).toBe('0');
  });
});
