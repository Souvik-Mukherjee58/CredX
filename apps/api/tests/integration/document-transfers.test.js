// A document is up to 20 MB and is held in memory while it travels, so the number of transfers at once is limited in both
// directions, and a client that goes away or stops reading gives its place back.
import http from 'node:http';
import { createTestApp, registerOrg, bearer, seedLending } from '../helpers/harness.js';
import { until } from '../helpers/waits.js';

const MB = 1024 * 1024;
const CSV = Buffer.from('date,description,amount\n2026-01-01,salary,1\n');

/** One API with a listening server, a borrower and a stored document. @param {Record<string, string>} [env] */
async function setUp(env) {
  const t = await createTestApp(env);
  const o = await registerOrg(t.api());
  const { borrower } = await seedLending(t.api(), o.token, 'DOWNL1234F');
  const server = http.createServer(t.app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const activity = t.modules.services.documentActivity;
  const upload = () =>
    t
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', CSV, 'statement.csv');
  return {
    t,
    o,
    port,
    borrower,
    upload,
    activity,
    download: (/** @type {string} */ id) =>
      t.api().get(`/api/v1/documents/${id}/content`).set(bearer(o.token)),
    /**
     * Asks for a document over a connection that takes nothing, and resolves once the answer is stuck in it. The writes
     * are held on the server's side, because how much a system buffers for a client that does not read differs: Windows
     * takes a whole document at once. `leave` closes the connection, as a person who closes the page does.
     * @param {string} id @returns {Promise<{ leave: () => void }>}
     */
    async stall(id) {
      /** @type {(() => void)[]} */
      const held = [];
      server.once('connection', (/** @type {any} */ socket) => {
        for (const method of ['_write', '_writev']) {
          const write = socket[method];
          socket[method] = (/** @type {unknown[]} */ ...args) => held.push(() => write.apply(socket, args));
        }
      });
      const req = http.get({
        port,
        host: '127.0.0.1',
        agent: false,
        path: `/api/v1/documents/${id}/content`,
        headers: { Authorization: `Bearer ${o.token}` },
      });
      req.on('error', () => undefined);
      await until(() => held.length > 0);
      return {
        leave() {
          req.destroy();
          for (const write of held) write();
        },
      };
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await t.close();
    },
  };
}

it('beyond DOWNLOAD_CONCURRENCY a download is 503 with Retry-After, until a reader is done or gone', async () => {
  const s = await setUp({ DOWNLOAD_CONCURRENCY: '1' });
  try {
    const { id } = (await s.upload()).body.data;
    const held = await s.stall(id);
    const refused = await s.download(id);
    expect([refused.status, refused.body.error?.code, refused.headers['retry-after']]).toEqual([
      503,
      'SERVICE_UNAVAILABLE',
      '5',
    ]);
    held.leave();
    await until(() => s.activity.downloading() === 0);
    // One after the other, more often than there are places: each gives its place back, also one that fails.
    expect((await s.download(id)).status).toBe(200);
    expect((await s.download('0190a000-0000-7000-8000-000000000000')).status).toBe(404);
    expect((await s.download(id)).status).toBe(200);
  } finally {
    await s.close();
  }
});

it('a reader that takes nothing for DOWNLOAD_STALL_TIMEOUT_MS is cut off and gives its place back', async () => {
  const s = await setUp({ DOWNLOAD_CONCURRENCY: '1', DOWNLOAD_STALL_TIMEOUT_MS: '300' });
  try {
    const { id } = (await s.upload()).body.data;
    await s.stall(id);
    expect(s.activity.downloading()).toBe(1);
    await until(() => s.activity.downloading() === 0);
    expect((await s.download(id)).status).toBe(200);
  } finally {
    await s.close();
  }
});

it('an upload that the client cuts off is not reported as a failure of the server', async () => {
  const s = await setUp();
  try {
    const req = http.request({
      port: s.port,
      method: 'POST',
      path: `/api/v1/borrowers/${s.borrower.id}/documents`,
      headers: {
        Authorization: `Bearer ${s.o.token}`,
        'Content-Type': 'multipart/form-data; boundary=x',
        'Content-Length': String(MB),
      },
    });
    req.on('error', () => undefined);
    req.write('--x\r\n');
    await until(() => s.activity.reading() === 1);
    req.destroy();
    await until(() => s.activity.reading() === 0);
    await new Promise((resolve) => setImmediate(resolve)); // the error handler runs after the place is given back
    const errors = s.t.logs.map((l) => JSON.parse(l)).filter((l) => l.level === 'error' || l.level >= 50);
    expect(errors).toEqual([]);
  } finally {
    await s.close();
  }
});
