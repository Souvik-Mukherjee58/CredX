// Observability (quality run 2.12, NFR-OBS-01): request ids, RED metrics per route pattern with no ids or PII in
// labels, outbox depth and lag gauges, /healthz and /readyz checking every store, and graceful shutdown.
import express from 'express';
import { createTestApp, registerOrg, bearer } from '../helpers/harness.js';
import { startServer } from '../../src/platform/lifecycle.js';
import { signal } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('NFR-OBS-01 metrics and health', () => {
  it('exposes RED metrics by route pattern, never by raw URL', async () => {
    const o = await registerOrg(t.api());
    const id = '00000000-0000-7000-8000-000000000000';
    await t.api().get(`/api/v1/borrowers/${id}`).set(bearer(o.token));
    await t.api().get('/api/v1/borrowers').set(bearer(o.token));
    const res = await t.api().get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toMatch(
      /credx_http_requests_total\{method="GET",route="\/api\/v1\/borrowers\/:id",status="404"\} \d+/,
    );
    expect(res.text).toMatch(
      /credx_http_request_duration_seconds_bucket\{le="0.1",method="GET",route="\/api\/v1\/borrowers"\}/,
    );
    expect(res.text).not.toContain(id);
    expect(res.text).not.toContain(o.email);
  });

  it('reports outbox depth and lag', async () => {
    const res = await t.api().get('/metrics');
    expect(res.text).toMatch(/^credx_outbox_pending_events \d+$/m);
    expect(res.text).toMatch(/^credx_outbox_oldest_unpublished_age_seconds [\d.e+-]+$/m);
  });

  it('task 8: connection-pool waits and audit-chain head time are measured apart', async () => {
    const o = await registerOrg(t.api());
    await t.api().get('/api/v1/borrowers').set(bearer(o.token));
    const res = await t.api().get('/metrics');
    const count = (/** @type {string} */ name) =>
      Number(new RegExp(String.raw`^${name}_count (\d+)$`, 'm').exec(res.text)?.[1]);
    expect(count('credx_db_pool_acquire_seconds')).toBeGreaterThan(0);
    expect(count('credx_audit_chain_head_seconds')).toBeGreaterThan(0);
  });

  it('every response carries a request id; an inbound UUID is kept, anything else is replaced', async () => {
    const id = '01900000-0000-7000-8000-00000000abcd';
    expect((await t.api().get('/healthz').set('X-Request-Id', id)).headers['x-request-id']).toBe(id);
    const replaced = (await t.api().get('/healthz').set('X-Request-Id', 'not-a-uuid')).headers[
      'x-request-id'
    ];
    expect(replaced).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('/readyz checks PostgreSQL, MongoDB and Redis', async () => {
    const res = await t.api().get('/readyz');
    expect(res.body).toEqual({ status: 'ok', checks: { postgres: 'ok', mongo: 'ok', redis: 'ok' } });
  });
});

describe('graceful shutdown', () => {
  it('finishes the request in flight, refuses new connections, then closes the stores', async () => {
    const entered = signal();
    const finish = signal();
    const outer = express();
    outer.get('/slow', async (_req, res) => {
      entered.fire();
      await finish.fired; // held until the test has seen new connections refused
      res.json({ done: true });
    });
    outer.use(t.app);
    let closed = false;
    const { shutdown, port } = await startServer({
      app: outer,
      port: 0,
      logger: /** @type {import('pino').Logger} */ (/** @type {unknown} */ ({ info: () => undefined })),
      close: async () => {
        closed = true;
      },
    });
    const base = `http://127.0.0.1:${port}`;
    const inFlight = fetch(`${base}/slow`);
    await entered.fired; // the request is in its handler before the shutdown starts
    const stopped = shutdown();
    expect(shutdown()).toBe(stopped); // a second signal does not start a second shutdown
    await expect(fetch(`${base}/healthz`)).rejects.toThrow();
    expect(closed).toBe(false); // the stores stay open while a request is in flight
    finish.fire();
    const res = await inFlight;
    expect([res.status, await res.json()]).toEqual([200, { done: true }]);
    await stopped;
    expect(closed).toBe(true);
  });
});
