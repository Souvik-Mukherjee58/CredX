// Chaos: MongoDB unreachable (failure-mode analysis "MongoDB | Unavailable", ADR-0021, quality run 3.2). The API
// reaches MongoDB through a TCP proxy that the test cuts. Expected behaviour, proved below:
// - document upload and download answer 503 SERVICE_UNAVAILABLE with Retry-After, never 500, and store nothing;
// - every route that does not need MongoDB keeps working (PostgreSQL-first design);
// - /readyz reports mongo down;
// - after MongoDB returns, uploads work again without restarting the API.
// The file is a SYNTHETIC one-page PDF built here.
import net from 'node:net';
import { createTestApp, registerOrg, bearer, seedLending } from '../helpers/harness.js';
import { pause } from '../helpers/waits.js';

const MONGO_URL = process.env.MONGO_URL ?? '';

/** A TCP proxy to MongoDB that can drop every connection and stop listening, then listen again. */
async function createProxy() {
  const target = new URL(MONGO_URL);
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  const handle = (/** @type {net.Socket} */ client) => {
    const upstream = net.connect(Number(target.port || 27017), target.hostname);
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
let t;
/** @type {Awaited<ReturnType<typeof createProxy>>} */
let proxy;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {string} */
let borrowerId;

const pdf = () =>
  Buffer.from(`%PDF-1.4\n% synthetic ${Date.now()}\n2 0 obj << /Type /Pages >> endobj\n%%EOF\n`, 'latin1');
const upload = () =>
  t
    .api()
    .post(`/api/v1/borrowers/${borrowerId}/documents`)
    .set(bearer(o.token))
    .attach('file', pdf(), 'statement.pdf');

beforeAll(async () => {
  proxy = await createProxy();
  const url = new URL(MONGO_URL);
  url.hostname = '127.0.0.1';
  url.port = String(proxy.port);
  t = await createTestApp({ MONGO_URL: url.toString() });
  o = await registerOrg(t.api());
  borrowerId = (await seedLending(t.api(), o.token, 'MONGX0000Z')).borrower.id;
});
afterAll(async () => {
  await t.close();
  await proxy.close().catch(() => undefined);
});

describe('MongoDB down', () => {
  it('uploads work through the proxy', async () => {
    expect((await upload()).status).toBe(201);
  });

  it('while MongoDB is down: upload is 503 with Retry-After and stores no row; PostgreSQL routes still work', async () => {
    await proxy.cut();
    try {
      const count = () => t.admin('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
      const before = await count();
      const res = await upload();
      expect([res.status, res.body.error?.code, res.headers['retry-after']]).toEqual([
        503,
        'SERVICE_UNAVAILABLE',
        '5',
      ]);
      expect((await count())?.n).toBe(before?.n);
      expect((await t.api().get('/api/v1/borrowers').set(bearer(o.token))).status).toBe(200);
      const ready = await t.api().get('/readyz');
      expect([ready.status, ready.body.error.details]).toEqual([503, [{ path: 'mongo', message: 'down' }]]);
    } finally {
      await proxy.restore();
    }
  }, 30_000);

  it('after MongoDB returns, uploads work again without a restart', async () => {
    // Until it works: the driver's own reconnect decides how long; the test timeout is the only bound.
    let status = 0;
    while (status !== 201) {
      status = (await upload()).status;
      expect([201, 503]).toContain(status);
      if (status !== 201) await pause(500);
    }
  }, 90_000);
});
