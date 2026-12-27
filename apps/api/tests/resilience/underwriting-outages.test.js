// Failure recovery during the underwriting flow: PostgreSQL, Redis and MongoDB each stop and
// return while cases are being decided and opened. The API and the consumer reach the stores through TCP proxies the
// test cuts and restores. Proved below: no partial decision (a decision row, the application's state, its history,
// audit and outbox event commit together or not at all), no stuck consumer (no attempts spent, nothing dead-lettered,
// entries handled once the store returns), the documented 503 responses, and recovery without a restart.
import { randomUUID } from 'node:crypto';
import { createTestApp, bearer } from '../helpers/harness.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { pause } from '../helpers/waits.js';
import { createDb } from '../../src/platform/db.js';
import { createSubmissionConsumer } from '../../src/modules/underwriting/index.js';
import { APPLICATION_TOPIC } from '../../src/modules/loan-applications/index.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let p;
/** @type {Record<'pg' | 'worker' | 'redis' | 'mongo', Awaited<ReturnType<typeof createTcpProxy>>>} */
const proxy = /** @type {any} */ ({});
/** @type {import('knex').Knex} */
let workerDb;

beforeAll(async () => {
  w = await createUnderwritingWorld();
  proxy.pg = await createTcpProxy(process.env.DATABASE_URL ?? '', 5432);
  proxy.worker = await createTcpProxy(process.env.WORKER_DATABASE_URL ?? '', 5432);
  proxy.redis = await createTcpProxy(process.env.REDIS_URL ?? '', 6379);
  proxy.mongo = await createTcpProxy(process.env.MONGO_URL ?? '', 27017);
  p = await createTestApp({
    DATABASE_URL: proxy.pg.url(),
    REDIS_URL: proxy.redis.url(),
    MONGO_URL: proxy.mongo.url(),
  });
  workerDb = createDb(proxy.worker.url(), 2);
}, 60_000);
afterAll(async () => {
  for (const x of Object.values(proxy)) await x.restore();
  await workerDb.destroy();
  await p.close();
  for (const x of Object.values(proxy)) await x.close();
  await w.t.close();
});

/** A maker decision sent through the proxied API. @param {{ id: string, version: number }} kase @param {Record<string, string>} [headers] */
const decideVia = (kase, headers = {}) =>
  p
    .api()
    .post(`/api/v1/underwriting/cases/${kase.id}/decisions`)
    .set(bearer(w.as.UNDERWRITER.token))
    .set('If-Match', `"${kase.version}"`)
    .set(headers)
    .send({ decision: 'REJECT', reasonCodes: ['LOW_INCOME'] });

/** Everything a decision writes, counted. @param {{ id: string }} kase @param {{ id: string }} app */
async function written(kase, app) {
  const n = async (/** @type {import('knex').Knex.QueryBuilder} */ q) =>
    Number((await q.count('* as n'))[0].n);
  return {
    decisions: await n(w.t.admin('underwriting_decisions').where({ case_id: kase.id })),
    history: await n(
      w.t.admin('application_state_history').where({ application_id: app.id, action: 'reject' }),
    ),
    events: await n(
      w.t.admin('outbox_events').where({ aggregate_id: app.id, event_type: 'loan_application.rejected' }),
    ),
    audits: await n(
      w.t.admin('audit_events').where({ entity_id: kase.id, action: 'underwriting_decision.recorded' }),
    ),
    status: (await w.t.admin('loan_applications').where({ id: app.id }).first('status')).status,
  };
}
const NONE = { decisions: 0, history: 0, events: 0, audits: 0, status: 'IN_UNDERWRITING' };
const ONCE = { decisions: 1, history: 1, events: 1, audits: 1, status: 'REJECTED' };

/** Retries a decision until it is accepted: the store's own recovery decides how long. @param {{ id: string, version: number }} kase */
async function decideOnceBack(kase) {
  for (;;) {
    const res = await decideVia(kase);
    expect([200, 503]).toContain(res.status);
    if (res.status === 200) return res;
    await pause(200);
  }
}

/** A submitted application's event on a private stream lane, and a consumer of that lane. */
async function laneWithEvent() {
  const app = await w.submitted();
  const prefix = `outage-${randomUUID()}:`;
  const stream = `${prefix}${APPLICATION_TOPIC}`;
  const group = 'underwriting-cases';
  const envelope = {
    eventId: randomUUID(),
    eventType: 'loan_application.submitted',
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    organizationId: w.o.orgId,
    aggregateType: 'loan_application',
    aggregateId: app.id,
    correlationId: null,
    causationId: null,
    producer: 'test',
    payload: {},
  };
  const consumerFor = (/** @type {import('knex').Knex} */ db, /** @type {import('ioredis').Redis} */ r) =>
    createSubmissionConsumer({
      db,
      redis: r,
      consumer: 'outage',
      service: w.t.modules.services.underwriting,
      prefix,
      group,
      blockMs: 50,
    });
  await consumerFor(w.t.workerDb, w.t.stores.redis.duplicate()).ensureGroup();
  await w.t.stores.redis.xadd(stream, '*', 'envelope', JSON.stringify(envelope));
  const cases = () => w.t.admin('underwriting_cases').where({ application_id: app.id }).select('id');
  return { app, stream, group, consumerFor, cases };
}

describe('PostgreSQL stops and returns', () => {
  it('case actions are 503 with Retry-After and leave nothing behind; after it returns the action succeeds once', async () => {
    const { app, kase } = await w.claimed();
    const { kase: queued } = await w.queued();
    await proxy.pg.cut();
    try {
      const res = await decideVia(kase);
      expect([res.status, res.body.error?.code, res.headers['retry-after']]).toEqual([
        503,
        'SERVICE_UNAVAILABLE',
        '5',
      ]);
      const claim = await p
        .api()
        .post(`/api/v1/underwriting/cases/${queued.id}/claim`)
        .set(bearer(w.as.UNDERWRITER_2.token))
        .set('If-Match', `"${queued.version}"`)
        .send({});
      expect(claim.status).toBe(503);
      expect(await written(kase, app)).toEqual(NONE);
    } finally {
      await proxy.pg.restore();
    }
    await decideOnceBack(kase);
    expect(await written(kase, app)).toEqual(ONCE);
  }, 90_000);

  it('a decision in flight when the database drops is all or nothing, and a retry finishes it once', async () => {
    for (let i = 0; i < 3; i += 1) {
      const { app, kase } = await w.claimed();
      const inFlight = decideVia(kase).then((r) => r);
      await pause(i * 3);
      await proxy.pg.cut();
      const res = await inFlight;
      await proxy.pg.restore();
      expect([200, 503]).toContain(res.status);
      expect(await written(kase, app)).toEqual(res.status === 200 ? ONCE : NONE);
      if (res.status !== 200) await decideOnceBack(kase);
      expect(await written(kase, app)).toEqual(ONCE);
    }
  }, 120_000);

  it('the consumer waits out the outage without spending attempts, then opens the case', async () => {
    const lane = await laneWithEvent();
    const consumer = lane.consumerFor(workerDb, w.t.stores.redis.duplicate());
    await proxy.worker.cut();
    try {
      for (let i = 0; i < 3; i += 1) expect(await consumer.tick()).toEqual({ done: 0, dead: 0, retry: 0 });
    } finally {
      await proxy.worker.restore();
    }
    while ((await lane.cases()).length === 0) await consumer.tick();
    expect(await w.t.stores.redis.xlen(`${lane.stream}:dlq`)).toBe(0);
    expect(await w.t.stores.redis.hlen(`${lane.stream}:attempts:${lane.group}`)).toBe(0);
    expect(await lane.cases()).toHaveLength(1);
  }, 90_000);
});

describe('Redis stops and returns', () => {
  it('decisions without an Idempotency-Key still work (fail open); with one they are 503 and write nothing', async () => {
    const { app, kase } = await w.claimed();
    await proxy.redis.cut();
    try {
      const keyed = await decideVia(kase, { 'Idempotency-Key': randomUUID() });
      expect([keyed.status, keyed.body.error?.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
      expect(await written(kase, app)).toEqual(NONE);
      const open = await decideVia(kase);
      expect(open.status).toBe(200);
    } finally {
      await proxy.redis.restore();
    }
    expect(await written(kase, app)).toEqual(ONCE);
  }, 90_000);

  it('the consumer fails its passes while Redis is gone and handles the entry once it returns', async () => {
    const lane = await laneWithEvent();
    const viaProxy = new (await import('ioredis')).Redis(proxy.redis.url(), { maxRetriesPerRequest: 1 });
    const consumer = lane.consumerFor(w.t.workerDb, viaProxy);
    await proxy.redis.cut();
    try {
      for (let i = 0; i < 2; i += 1)
        await expect(consumer.tick()).rejects.toThrow(/max retries|closed|ECONN/i);
      expect(await lane.cases()).toEqual([]);
    } finally {
      await proxy.redis.restore();
    }
    for (;;) {
      const counts = await consumer.tick().catch(() => null); // reconnecting: a failed pass is retried, as the worker does
      if ((await lane.cases()).length > 0) break;
      if (counts === null) await pause(100);
    }
    expect(await lane.cases()).toHaveLength(1);
    expect(await w.t.stores.redis.xlen(`${lane.stream}:dlq`)).toBe(0);
    viaProxy.disconnect();
  }, 90_000);
});

describe('MongoDB stops and returns', () => {
  it('the underwriting flow does not need it: decisions work, /readyz reports it, and it recovers', async () => {
    const { app, kase } = await w.claimed();
    await proxy.mongo.cut();
    try {
      expect((await decideVia(kase)).status).toBe(200);
      const ready = await p.api().get('/readyz');
      expect([ready.status, ready.body.error?.details]).toEqual([503, [{ path: 'mongo', message: 'down' }]]);
    } finally {
      await proxy.mongo.restore();
    }
    expect(await written(kase, app)).toEqual(ONCE);
    for (;;) {
      const ready = await p.api().get('/readyz');
      if (ready.status === 200) break;
      await pause(500);
    }
  }, 120_000);
});
