// R3-F-01: a hostile 20 MB upload never blocks the API. The scan runs on a worker thread with a time limit, so
// /healthz keeps answering while it runs, and a scan that runs out of time is refused, never stored.
import { createTestApp, registerOrg, bearer, seedLending, unique } from '../helpers/harness.js';
import { until } from '../helpers/waits.js';

const MB = 1024 * 1024;

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {string} */
let borrowerId;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  borrowerId = (await seedLending(t.api(), o.token, 'ISOLA1234F')).borrower.id;
});
afterAll(() => t.close());

/** @param {Buffer} data */
const upload = (data) =>
  t
    .api()
    .post(`/api/v1/borrowers/${borrowerId}/documents`)
    .set(bearer(o.token))
    .attach('file', data, 'statement.pdf');

/**
 * Probes /healthz back to back until `work` settles. Returns the work's result, the probes, and how many probes were
 * answered while a scan was running in the worker pool: a scan on the main thread would let none be answered until
 * it ended. A count of events, not a latency limit, so a slow machine cannot fail it (task 6).
 * @template T @param {Promise<T>} work
 */
async function probeWhile(work) {
  let done = false;
  const settled = work.finally(() => {
    done = true;
  });
  const { scans } = t.modules.services.documentActivity;
  let probes = 0;
  let duringScan = 0;
  while (!done) {
    const scanning = scans().running > 0;
    const res = await t.api().get('/healthz');
    expect(res.status).toBe(200);
    probes += 1;
    if (scanning && scans().running > 0) duringScan += 1; // a scan ran before and after this whole probe
  }
  return { result: await settled, probes, duringScan };
}

describe('R3-F-01 a hostile upload cannot block the API', () => {
  it.each([
    ['a 20 MB run of digits (quadratic for the old scan)', () => Buffer.alloc(20 * MB - 128, '1'), 201],
    ['20 MB of streams inside one object', () => Buffer.from('stream\nx\nendstream\n'.repeat(1.1e6)), 400],
  ])('%s: /healthz stays responsive and the outcome is fixed', async (_name, body, status) => {
    const hostile = Buffer.concat([Buffer.from(`%PDF-1.4\n% ${unique()}\n`, 'latin1'), body()]);
    const { result, probes, duringScan } = await probeWhile(Promise.resolve(upload(hostile)));
    expect(result.status).toBe(status);
    expect(probes).toBeGreaterThan(1);
    expect(duringScan).toBeGreaterThan(0);
  });
});

describe('R3-F-01 scan limits on the upload route', () => {
  /** @type {Awaited<ReturnType<typeof createTestApp>>} */
  let slow;
  beforeAll(async () => {
    // A 1 ms budget: any real scan runs out of time, as a pathological file would.
    slow = await createTestApp({ PDF_SCAN_TIMEOUT_MS: '1' });
  });
  afterAll(() => slow.close());

  it('a scan that runs out of time is refused with 400 and nothing is stored', async () => {
    const pdf = Buffer.from(`%PDF-1.4\n% ${unique()}\n${'1 0 obj << >> endobj\n'.repeat(50_000)}%%EOF\n`);
    const before = await slow.admin('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
    const res = await slow
      .api()
      .post(`/api/v1/borrowers/${borrowerId}/documents`)
      .set(bearer(o.token))
      .attach('file', pdf, 'statement.pdf');
    expect([res.status, res.body.error?.details?.[0]?.message]).toEqual([400, 'scan timed out']);
    const after = await slow.admin('documents').where({ borrower_id: borrowerId }).count({ n: '*' }).first();
    expect(after?.n).toBe(before?.n);
  });

  it('ambiguous structure is refused with its own message', async () => {
    const res = await upload(Buffer.from(`%PDF-1.4\n% ${unique()}\n1 0 obj << /A (unclosed >> endobj\n`));
    expect([res.status, res.body.error?.details?.[0]?.message]).toEqual([400, 'ambiguous structure']);
  });
});

describe('review round 2, finding 4: upload bodies in flight are bounded', () => {
  it('beyond UPLOAD_CONCURRENCY bodies being read, an upload is 503 with Retry-After, before its body is read', async () => {
    const http = await import('node:http');
    const one = await createTestApp({ UPLOAD_CONCURRENCY: '1' });
    const server = one.app.listen(0);
    try {
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
      // A slow client: headers and the start of a body, then nothing, holding the only reading slot.
      const held = http.request({
        port,
        method: 'POST',
        path: `/api/v1/borrowers/${borrowerId}/documents`,
        headers: {
          Authorization: `Bearer ${o.token}`,
          'Content-Type': 'multipart/form-data; boundary=held',
          'Content-Length': String(10 * MB),
        },
      });
      held.on('error', () => undefined);
      held.write('--held\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n%PDF-1.4\n');
      // The server is reading the held body: it holds the only slot (an event, not a 300 ms guess).
      await until(() => one.modules.services.documentActivity.reading() === 1);
      const res = await one
        .api()
        .post(`/api/v1/borrowers/${borrowerId}/documents`)
        .set(bearer(o.token))
        .attach('file', Buffer.from(`%PDF-1.4\n% ${unique()}\n`), 'b.pdf');
      expect([res.status, res.body.error?.code, res.headers['retry-after']]).toEqual([
        503,
        'SERVICE_UNAVAILABLE',
        '5',
      ]);
      held.destroy();
    } finally {
      server.close();
      await one.close();
    }
  });
});
