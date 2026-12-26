// R3-F-01: a hostile 20 MB upload never blocks the API. The scan runs on a worker thread with a time limit, so
// /healthz keeps answering while it runs, and a scan that runs out of time is refused, never stored.
import { createTestApp, registerOrg, bearer, seedLending, unique } from '../helpers/harness.js';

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
 * Probes /healthz back to back until `work` settles; returns the work's result and the slowest probe.
 * @template T @param {Promise<T>} work
 */
async function probeWhile(work) {
  let done = false;
  const settled = work.finally(() => {
    done = true;
  });
  let worstMs = 0;
  let probes = 0;
  while (!done) {
    const started = performance.now();
    const res = await t.api().get('/healthz');
    expect(res.status).toBe(200);
    worstMs = Math.max(worstMs, performance.now() - started);
    probes += 1;
  }
  return { result: await settled, worstMs, probes };
}

describe('R3-F-01 a hostile upload cannot block the API', () => {
  it.each([
    ['a 20 MB run of digits (quadratic for the old scan)', () => Buffer.alloc(20 * MB - 128, '1'), 201],
    ['20 MB of streams inside one object', () => Buffer.from('stream\nx\nendstream\n'.repeat(1.1e6)), 400],
  ])('%s: /healthz stays responsive and the outcome is fixed', async (_name, body, status) => {
    const hostile = Buffer.concat([Buffer.from(`%PDF-1.4\n% ${unique()}\n`, 'latin1'), body()]);
    const { result, worstMs, probes } = await probeWhile(Promise.resolve(upload(hostile)));
    expect(result.status).toBe(status);
    expect(probes).toBeGreaterThan(1);
    expect(worstMs).toBeLessThan(250);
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
    const before = await slow.stores
      .db('documents')
      .where({ borrower_id: borrowerId })
      .count({ n: '*' })
      .first();
    const res = await slow
      .api()
      .post(`/api/v1/borrowers/${borrowerId}/documents`)
      .set(bearer(o.token))
      .attach('file', pdf, 'statement.pdf');
    expect([res.status, res.body.error?.details?.[0]?.message]).toEqual([400, 'scan timed out']);
    const after = await slow.stores
      .db('documents')
      .where({ borrower_id: borrowerId })
      .count({ n: '*' })
      .first();
    expect(after?.n).toBe(before?.n);
  });

  it('ambiguous structure is refused with its own message', async () => {
    const res = await upload(Buffer.from(`%PDF-1.4\n% ${unique()}\n1 0 obj << /A (unclosed >> endobj\n`));
    expect([res.status, res.body.error?.details?.[0]?.message]).toEqual([400, 'ambiguous structure']);
  });
});
