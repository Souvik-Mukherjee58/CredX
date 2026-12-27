// Tracing one request (finish run, task 10): the request id travels from the API request through the outbox row, the
// stream entry and the consumer into its log lines and the audit events its handler writes. /metrics reports failed
// and dead-lettered messages, consumer lag and pending entries, and the age of the oldest unclaimed case, with no
// personal data, ids or tenants in metrics or logs.
import { Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  unique,
} from '../helpers/harness.js';
import { createRelay } from '../../src/platform/outbox.js';
import { redisStreamSink } from '../../src/platform/outbox-sink.js';
import { createLogger } from '../../src/platform/logger.js';
import { createMetrics } from '../../src/platform/metrics.js';
import { createStreamConsumer } from '../../src/platform/stream-consumer.js';
import { createSubmissionConsumer } from '../../src/modules/underwriting/index.js';
import { APPLICATION_TOPIC } from '../../src/modules/loan-applications/index.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

/** A synthetic PAN: five letters, four digits, one letter. */
const pan = () => {
  const letter = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
  return `TR${letter()}${letter()}${letter()}${1000 + Math.floor(Math.random() * 9000)}Z`;
};

/** A logger whose lines are kept, as the worker's would be shipped. */
function capturingLogger() {
  /** @type {Record<string, unknown>[]} */
  const lines = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      for (const l of chunk.toString().split('\n').filter(Boolean)) lines.push(JSON.parse(l));
      cb();
    },
  });
  return { logger: createLogger({ level: 'info', destination }), lines };
}

/** A submitted application, submitted with the given request id. @param {string} requestId */
async function submittedWith(requestId) {
  const seed = await seedLending(t.api(), o.token, pan());
  const app = await createApplication(t.api(), o.token, seed);
  const res = await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set(bearer(o.token))
    .set('If-Match', '"1"')
    .set('X-Request-Id', requestId)
    .send({});
  expect(res.status).toBe(200);
  return app;
}

/** A private stream lane for one test. */
const lane = () => {
  const prefix = `trace-${unique()}:`;
  return { prefix, stream: `${prefix}${APPLICATION_TOPIC}`, group: `g-${unique()}` };
};

describe('one request id from the API to the consumer', () => {
  it('is on the outbox row, the stream entry, the consumer’s log lines and the case’s audit event', async () => {
    const requestId = randomUUID();
    const app = await submittedWith(requestId);
    const row = await t
      .admin('outbox_events')
      .where({ aggregate_id: app.id, event_type: 'loan_application.submitted' })
      .first();
    expect(row.correlation_id).toBe(requestId);
    const l = lane();
    const relay = createRelay({
      db: t.workerDb,
      sink: redisStreamSink(t.stores.redis, l.prefix),
      owner: `trace-${unique()}`,
    });
    const published = () =>
      t.admin('outbox_events').where({ id: row.id }).whereNotNull('published_at').first('id');
    while (!(await published())) await relay.tick();
    const entries = await t.stores.redis.xrange(l.stream, '-', '+');
    const mine = entries
      .map(([, f]) => JSON.parse(f[f.indexOf('envelope') + 1]))
      .find((e) => e.eventId === row.id);
    expect(mine.correlationId).toBe(requestId);

    const { logger, lines } = capturingLogger();
    const consumer = createSubmissionConsumer({
      db: t.workerDb,
      redis: t.stores.redis.duplicate(),
      logger,
      consumer: 'trace-consumer',
      service: t.modules.services.underwriting,
      prefix: l.prefix,
      group: l.group,
      blockMs: 50,
    });
    await consumer.ensureGroup();
    const cases = () => t.admin('underwriting_cases').where({ application_id: app.id });
    while ((await cases()).length === 0) await consumer.tick();
    const [kase] = await cases();
    const audit = await t
      .admin('audit_events')
      .where({ entity_id: kase.id, action: 'underwriting_case.created' })
      .first();
    expect(audit.request_id).toBe(requestId);
    const handled = lines.filter((x) => x.msg === 'event handled' && x.entryId);
    expect(handled.some((x) => x.requestId === requestId && x.orgId === o.orgId)).toBe(true);
    for (const x of lines) expect(JSON.stringify(x)).not.toContain(o.email);
  });

  it('an event with no request id is handled under a new one, still on its log lines and audit event', async () => {
    const l = lane();
    const { logger, lines } = capturingLogger();
    /** @type {string[]} */
    const seen = [];
    const consumer = createStreamConsumer({
      db: t.workerDb,
      redis: t.stores.redis.duplicate(),
      stream: l.stream,
      group: l.group,
      consumer: 'c1',
      eventTypes: ['x.happened'],
      logger,
      blockMs: 50,
      handle: async () => {
        seen.push('handled');
      },
    });
    await consumer.ensureGroup();
    const envelope = {
      eventId: randomUUID(),
      eventType: 'x.happened',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      organizationId: o.orgId,
      aggregateType: 'x',
      aggregateId: randomUUID(),
      correlationId: null,
      causationId: null,
      producer: 'test',
      payload: {},
    };
    await t.stores.redis.xadd(l.stream, '*', 'envelope', JSON.stringify(envelope));
    expect(await consumer.tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    const line = lines.find((x) => x.msg === 'event handled');
    expect(line?.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('delivery metrics', () => {
  it('report failed and dead-lettered messages, lag and pending entries per stream and group, without ids', async () => {
    const l = lane();
    const metrics = createMetrics({
      db: t.stores.db,
      redis: t.stores.redis,
      groups: [{ stream: l.stream, group: l.group }],
    });
    let fail = true;
    const consumer = createStreamConsumer({
      db: t.workerDb,
      redis: t.stores.redis.duplicate(),
      stream: l.stream,
      group: l.group,
      consumer: 'c1',
      eventTypes: ['x.happened'],
      blockMs: 50,
      maxDeliveries: 5,
      batch: 1,
      handle: async () => {
        if (fail) throw new Error('transient');
      },
    });
    await consumer.ensureGroup();
    const envelope = (/** @type {string} */ id) => ({
      eventId: id,
      eventType: 'x.happened',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      organizationId: o.orgId,
      aggregateType: 'x',
      aggregateId: randomUUID(),
      correlationId: null,
      causationId: null,
      producer: 'test',
      payload: { email: o.email },
    });
    for (let i = 0; i < 3; i += 1)
      await t.stores.redis.xadd(l.stream, '*', 'envelope', JSON.stringify(envelope(randomUUID())));
    await t.stores.redis.xadd(l.stream, '*', 'envelope', '{not json');
    const value = async (/** @type {string} */ name) => {
      const text = await metrics.registry.metrics();
      const line = text
        .split('\n')
        .find((x) => x.startsWith(`${name}{`) && x.includes(`stream="${l.stream}"`));
      expect(text).not.toContain(o.email);
      expect(text).not.toContain(o.orgId);
      return Number(line?.split(' ').pop());
    };
    expect(await value('credx_stream_consumer_lag')).toBe(4);
    expect(await value('credx_stream_oldest_unprocessed_age_seconds')).toBeGreaterThan(0);
    expect(await consumer.tick()).toEqual({ done: 0, dead: 0, retry: 1 }); // the first entry fails: left pending
    expect(await value('credx_stream_failed_messages')).toBe(1);
    expect(await value('credx_stream_consumer_pending')).toBe(1);
    expect(await value('credx_stream_consumer_lag')).toBe(3);
    fail = false;
    while ((await value('credx_stream_consumer_lag')) > 0) await consumer.tick();
    expect(await value('credx_stream_dead_lettered_messages')).toBe(1); // the malformed entry
    expect(await value('credx_stream_dead_letters_waiting')).toBe(1);
  });

  it('report the age of the oldest unclaimed case over every tenant, as a number only', async () => {
    const seed = await seedLending(t.api(), o.token, pan());
    const app = await createApplication(t.api(), o.token, seed);
    const submitted = await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    expect(submitted.status).toBe(200);
    const row = await t.admin('loan_applications').where({ id: app.id }).first();
    const kase = {
      organization_id: o.orgId,
      id: randomUUID(),
      application_id: app.id,
      product_id: row.product_id,
    };
    await t.admin('underwriting_cases').insert({ ...kase, created_at: new Date(Date.now() - 3_600_000) });
    const res = await t.api().get('/metrics');
    const line = res.text
      .split('\n')
      .find((x) => x.startsWith('credx_underwriting_oldest_unclaimed_case_age_seconds '));
    expect(Number(line?.split(' ')[1])).toBeGreaterThanOrEqual(3600);
    expect(res.text).not.toContain(app.id);
    expect(res.text).not.toContain(o.email);
  });
});
