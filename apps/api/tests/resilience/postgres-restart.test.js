// Chaos: PostgreSQL restarting (ADR-0021, quality run 3.2). The API reaches PostgreSQL through a TCP proxy that the
// test cuts (every connection reset, the port refusing) and restores, as a database restart looks to a client.
// Expected behaviour, proved below:
// - while it is down, requests get 503 SERVICE_UNAVAILABLE with Retry-After, never 500, and /readyz says postgres down;
// - a request in flight when the connection drops ends in 200 or 503, never 500;
// - after the restart the API recovers without being restarted itself.
import net from 'node:net';
import { createTestApp, registerOrg, bearer } from '../helpers/harness.js';
import { pause } from '../helpers/waits.js';

const DB_URL = process.env.DATABASE_URL ?? '';

/** A TCP proxy to PostgreSQL that can drop every connection and stop listening, then listen again. */
async function createProxy() {
  const target = new URL(DB_URL);
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  const handle = (/** @type {net.Socket} */ client) => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on('close', () => sockets.delete(s));
      s.on('error', () => s.destroy());
    }
    client.pipe(upstream).pipe(client);
  };
  let server = net.createServer(handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    async cut() {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
    },
    async restore() {
      server = net.createServer(handle);
      await new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(undefined)));
    },
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let direct;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let viaProxy;
/** @type {Awaited<ReturnType<typeof createProxy>>} */
let proxy;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;

beforeAll(async () => {
  direct = await createTestApp();
  o = await registerOrg(direct.api());
  proxy = await createProxy();
  const url = new URL(DB_URL);
  url.hostname = '127.0.0.1';
  url.port = String(proxy.port);
  viaProxy = await createTestApp({ DATABASE_URL: url.toString() });
});
afterAll(async () => {
  await viaProxy.close();
  await proxy.close().catch(() => undefined);
  await direct.close();
});

const get = () => viaProxy.api().get('/api/v1/borrowers').set(bearer(o.token));

describe('PostgreSQL restart', () => {
  it('serves normally through the proxy', async () => {
    expect((await get()).status).toBe(200);
  });

  it('while PostgreSQL is down: 503 with Retry-After, never 500; /readyz reports postgres down', async () => {
    await proxy.cut();
    for (let i = 0; i < 3; i += 1) {
      const res = await get();
      expect([res.status, res.body.error.code, res.headers['retry-after']]).toEqual([
        503,
        'SERVICE_UNAVAILABLE',
        '5',
      ]);
      expect(res.text).not.toMatch(/ECONNREFUSED|stack|\bat /);
    }
    const login = await viaProxy
      .api()
      .post('/api/v1/auth/login')
      .send({ email: o.email, password: 'whatever-123' });
    expect(login.status).toBe(503);
    const ready = await viaProxy.api().get('/readyz');
    expect(ready.status).toBe(503);
    expect(ready.body.error.details).toContainEqual({ path: 'postgres', message: 'down' });
  });

  it('after the restart the API recovers by itself', async () => {
    await proxy.restore();
    // Until it works: the pool's reconnect decides how long; the test timeout is the only bound.
    let status = 0;
    while (status !== 200) {
      status = (await get()).status;
      expect([200, 503]).toContain(status);
      if (status !== 200) await pause(100);
    }
  }, 60_000);

  it('a request in flight when every connection drops ends in 200 or 503, never 500', async () => {
    const inFlight = viaProxy
      .api()
      .get('/api/v1/dashboard/summary')
      .set(bearer(o.token))
      .then((r) => r);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await proxy.cut();
    const res = await inFlight;
    // On a 500, show which error escaped the 503 mapping (the in-memory log keeps its name and message).
    const escaped = viaProxy.logs.filter((l) => l.includes('unhandled error')).map((l) => JSON.parse(l).err);
    expect({ status: [200, 503].includes(res.status) ? 'ok' : res.status, escaped }).toEqual({
      status: 'ok',
      escaped: [],
    });
    await proxy.restore();
  });
});
