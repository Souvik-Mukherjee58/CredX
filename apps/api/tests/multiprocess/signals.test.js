// Start-up and shutdown of real processes with real signals (A6).
import net from 'node:net';
import { bearer, createAdminDb, createTestApp, registerOrg, seedLending } from '../helpers/harness.js';
import { freePort } from '../helpers/processes.js';
import { startSignalable } from '../helpers/signalable.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { lockWaiter } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof seedLending>>['product']} */
let product;
const admin = createAdminDb();
/** @type {ReturnType<typeof startSignalable>[]} */
const started = [];

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  ({ product } = await seedLending(t.api(), o.token));
});
afterEach(async () => {
  await Promise.all(started.splice(0).map((p) => p.destroy()));
});
afterAll(async () => {
  await admin.destroy();
  await t.close();
});

/** @param {Record<string, string>} [env] */
async function api(env = {}) {
  const port = await freePort();
  const proc = startSignalable('src/server.js', { PORT: String(port), ...env });
  started.push(proc);
  return { ...proc, url: `http://127.0.0.1:${port}` };
}

/** A request the server cannot finish until `release`: it waits for a row this test holds. @param {string} url */
async function heldRequest(url) {
  const holder = await admin.transaction();
  await holder('loan_products').where({ id: product.id }).forUpdate().first();
  const answer = fetch(`${url}/api/v1/loan-products/${product.id}`, {
    method: 'PATCH',
    headers: { ...bearer(o.token), 'if-match': '"99"', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Held' }),
  }).then(
    (r) => r.status,
    () => 'cut',
  );
  await lockWaiter(admin, ['transactionid', 'tuple']);
  return { answer, release: () => holder.rollback() };
}

describe('API', () => {
  it('SIGTERM finishes the request in flight and exits 0', async () => {
    const p = await api();
    await p.logged('api listening');
    const { answer, release } = await heldRequest(p.url);
    p.signal();
    await p.logged('shutdown started');
    await release();
    expect(await answer).toBe(409); // answered by the handler (a stale version), not cut
    expect(await p.exited).toBe(0);
    expect(p.output()).toContain('shutdown complete');
  });

  it('a second SIGTERM cuts the remaining connections', async () => {
    const p = await api();
    await p.logged('api listening');
    const { answer, release } = await heldRequest(p.url);
    p.signal();
    await p.logged('shutdown started');
    p.signal();
    expect(await answer).toBe('cut'); // while the row is still held
    await release();
    expect(await p.exited).toBe(0);
  });

  it('exits non-zero when the shutdown outlives its deadline', async () => {
    const p = await api({ SHUTDOWN_TIMEOUT_MS: '500' });
    await p.logged('api listening');
    const { release } = await heldRequest(p.url);
    p.signal();
    expect(await p.exited).toBe(1);
    expect(p.output()).toContain('shutdown took too long');
    await release();
  });

  it('SIGTERM while it still waits for Redis is a clean stop', async () => {
    const p = await api({ REDIS_URL: `redis://127.0.0.1:${await freePort()}` });
    await p.logged('redis connection error');
    p.signal();
    expect(await p.exited).toBe(0);
    expect(p.output()).not.toContain('api listening');
  });

  it('a port in use ends the start with a clear line and code 1', async () => {
    const other = net.createServer();
    await new Promise((resolve) => other.listen(0, () => resolve(undefined)));
    const { port } = /** @type {net.AddressInfo} */ (other.address());
    const p = startSignalable('src/server.js', { PORT: String(port) }, { native: true });
    started.push(p);
    expect(await p.exited).toBe(1);
    const line = p
      .output()
      .split('\n')
      .find((l) => l.includes('cannot listen on the port'));
    expect(JSON.parse(line ?? '{}')).toMatchObject({ port, err: { code: 'EADDRINUSE' } });
    other.close();
  });
});

describe('worker', () => {
  it('waits for a Redis that is down at boot, starts when it is back, and stops at once', async () => {
    const proxy = await createTcpProxy(String(process.env.REDIS_URL), 6379);
    await proxy.cut();
    const p = startSignalable('src/worker.js', { REDIS_URL: proxy.url() });
    started.push(p);
    await p.logged('waiting for redis before starting');
    await proxy.restore();
    await p.logged('submission consumer started');
    await p.logged('retention pass finished'); // it now waits a minute for the next pass
    const asked = Date.now();
    p.signal();
    expect(await p.exited).toBe(0);
    expect(Date.now() - asked).toBeLessThan(10_000);
    expect(p.output()).toContain('worker stopped');
    // One line for the first error and one for the recovery, not one per attempt, and nothing secret.
    expect(p.output().match(/redis connection error/g)?.length).toBeLessThanOrEqual(2);
    expect(p.output()).not.toMatch(/ioredis\] Unhandled|local_only/);
    await proxy.close();
  });

  it('SIGTERM while Redis is still down ends the wait', async () => {
    const p = startSignalable('src/worker.js', { REDIS_URL: `redis://127.0.0.1:${await freePort()}` });
    started.push(p);
    await p.logged('waiting for redis before starting');
    p.signal();
    expect(await p.exited).toBe(0);
  });
});
