// The submission consumer (SDE-3 hardening, task 5): a submitted application gets exactly one underwriting case through
// the relay's Redis Stream and a consumer group. Entries are acknowledged only after the transaction commits; a
// consumer killed before the commit or between the commit and the acknowledgement leaves the entry pending, another
// consumer reclaims it, and exactly one case results. Poison entries go to the dead-letter stream; retries are capped.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  unique,
} from '../helpers/harness.js';
import { createRelay, envelopeOf } from '../../src/platform/outbox.js';
import { redisStreamSink } from '../../src/platform/outbox-sink.js';
import { createStreamConsumer, replayStreamDeadLetters } from '../../src/platform/stream-consumer.js';
import { createSubmissionConsumer, SUBMISSION_GROUP } from '../../src/modules/underwriting/index.js';
import { APPLICATION_TOPIC } from '../../src/modules/loan-applications/index.js';
import { signal, lockWaiter } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {import('ioredis').Redis} */
let redis;
let panSeq = Math.floor(Math.random() * 9000);

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  redis = t.stores.redis.duplicate();
});
afterAll(async () => {
  redis.disconnect();
  await t.close();
});

/** An isolated stream and group per test. */
function lane() {
  const prefix = `test-${unique()}:`;
  return { prefix, stream: `${prefix}${APPLICATION_TOPIC}`, group: `uw-test-${unique()}` };
}

/** A submitted application and its submitted event's envelope from the outbox. */
async function submitted() {
  panSeq += 1;
  const seed = await seedLending(t.api(), o.token, `SUBCQ${String(panSeq).padStart(4, '0')}Z`);
  const app = await createApplication(t.api(), o.token, seed);
  const res = await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set(bearer(o.token))
    .set('If-Match', '"1"')
    .send({});
  expect(res.status).toBe(200);
  const row = await t
    .admin('outbox_events')
    .where({ aggregate_id: app.id, event_type: 'loan_application.submitted' })
    .first();
  return { app, envelope: envelopeOf(row) };
}

/** Appends an entry as the relay sink does. @param {string} stream @param {unknown} envelope */
const publish = (stream, envelope) =>
  redis.xadd(stream, '*', 'key', 'k', 'eventId', 'e', 'envelope', JSON.stringify(envelope));

/** @param {{ prefix: string, group: string }} l @param {string} [name] @param {Record<string, unknown>} [extra] */
const consumerFor = (l, name = 'consumer-a', extra = {}) =>
  createSubmissionConsumer({
    db: t.workerDb,
    redis,
    consumer: name,
    service: t.modules.services.underwriting,
    prefix: l.prefix,
    group: l.group,
    blockMs: 50,
    minIdleMs: 50,
    ...extra,
  });

const casesOf = async (/** @type {string} */ applicationId) =>
  t.admin('underwriting_cases').where({ application_id: applicationId });
const pendingOf = async (/** @type {{ stream: string, group: string }} */ l) =>
  Number((await redis.xpending(l.stream, l.group))[0]);

/** Runs the consumer in a child process that kills itself at `crashAt`. @param {ReturnType<typeof lane>} l @param {string} crashAt */
function crashingConsumer(l, crashAt) {
  const script = fileURLToPath(new URL('../fixtures/workers/consumer-crash.js', import.meta.url));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, STREAM_PREFIX: l.prefix, GROUP: l.group, CRASH_AT: crashAt },
      stdio: 'ignore',
    });
    child.on('exit', (code, signal) => resolve({ code, signal }));
  });
}

describe('task 5: one case per submitted application', () => {
  it('the relay publishes the submitted event and the consumer opens exactly one case, then acknowledges', async () => {
    const l = lane();
    const { app } = await submitted();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    const relay = createRelay({
      db: t.workerDb,
      sink: redisStreamSink(t.stores.redis, l.prefix),
      owner: 'relay-t5',
    });
    // The shared test database may hold older unpublished events; relay until this application's event is out.
    const published = () =>
      t
        .admin('outbox_events')
        .where({ aggregate_id: app.id, event_type: 'loan_application.submitted' })
        .whereNotNull('published_at')
        .first('id');
    for (let i = 0; i < 50 && !(await published()); i += 1) await relay.tick();
    expect(await published()).toBeDefined();
    // The relay may have published older events into this lane first; consume until this application's case exists.
    for (let i = 0; i < 50 && (await casesOf(app.id)).length === 0; i += 1) await consumer.tick();
    const cases = await casesOf(app.id);
    expect(cases.map((c) => c.status)).toEqual(['NEW']);
    expect(await pendingOf(l)).toBe(0);
    const audit = await t
      .admin('audit_events')
      .where({ entity_id: cases[0].id, action: 'underwriting_case.created' });
    expect(audit.map((a) => a.actor_type)).toEqual(['SYSTEM']);
  });

  it('a duplicate delivery (the relay publishes at least once) still gives one case', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    await publish(l.stream, envelope);
    await publish(l.stream, envelope);
    expect(await consumer.tick()).toEqual({ done: 2, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toHaveLength(1);
    const dedupe = await t
      .admin('processed_events')
      .where({ consumer_group: l.group, event_id: envelope.eventId });
    expect(dedupe).toHaveLength(1);
  });

  it('killed before the commit: no case and the entry stays pending; another consumer reclaims it: one case', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    await consumerFor(l).ensureGroup();
    await publish(l.stream, envelope);
    const exit = await crashingConsumer(l, 'before_commit');
    expect(exit).not.toEqual({ code: 3, signal: null }); // it died while handling, not after
    expect(await casesOf(app.id)).toEqual([]);
    expect(await pendingOf(l)).toBe(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(await consumerFor(l, 'survivor').tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toHaveLength(1);
    expect(await pendingOf(l)).toBe(0);
  });

  it('killed between the commit and the acknowledgement: the redelivery only acknowledges; one case', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    await consumerFor(l).ensureGroup();
    await publish(l.stream, envelope);
    const exit = await crashingConsumer(l, 'before_ack');
    expect(exit).not.toEqual({ code: 3, signal: null });
    expect(await casesOf(app.id)).toHaveLength(1);
    expect(await pendingOf(l)).toBe(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(await consumerFor(l, 'survivor').tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toHaveLength(1);
    expect(await pendingOf(l)).toBe(0);
  });

  it('other event types are acknowledged and ignored; a withdrawn application gets no case', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    await publish(l.stream, { ...envelope, eventId: randomUUID(), eventType: 'loan_application.withdrawn' });
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Changed plans' });
    await publish(l.stream, envelope);
    expect(await consumer.tick()).toEqual({ done: 2, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toEqual([]);
  });
});

describe('review round 1, finding 8: the consumer reads the application under its row lock', () => {
  it('a withdrawal that commits while the consumer waits leaves no open case', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    await publish(l.stream, envelope);
    const locked = signal();
    const release = signal();
    const held = t.admin.transaction(async (tx) => {
      await tx('loan_applications').where({ id: app.id }).forUpdate().first();
      await tx('loan_applications').where({ id: app.id }).update({ status: 'WITHDRAWN' });
      locked.fire();
      await release.fired;
    });
    await locked.fired;
    const tick = consumer.tick();
    await lockWaiter(t.admin, ['transactionid', 'tuple']); // the consumer waits on the application row lock
    release.fire();
    await held;
    expect(await tick).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toEqual([]);
  });
});

describe('task 5: poison entries and capped retries', () => {
  it('a malformed entry and an event for an unknown application go to the dead letters, acknowledged', async () => {
    const l = lane();
    const { envelope } = await submitted();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    await redis.xadd(l.stream, '*', 'envelope', '{not json');
    await publish(l.stream, { ...envelope, eventId: randomUUID(), aggregateId: randomUUID() });
    expect(await consumer.tick()).toEqual({ done: 0, dead: 2, retry: 0 });
    expect(await pendingOf(l)).toBe(0);
    const dead = await redis.xrange(consumer.dlq, '-', '+');
    expect(dead.map(([, f]) => f[f.indexOf('reason') + 1])).toEqual([
      'not a valid event envelope',
      'the submitted application does not exist in its organization',
    ]);
  });

  it('a transient failure is retried on reclaim, and dead-lettered after maxDeliveries', async () => {
    const l = lane();
    const { envelope } = await submitted();
    let calls = 0;
    const consumer = createStreamConsumer({
      db: t.workerDb,
      redis,
      stream: l.stream,
      group: l.group,
      consumer: 'flaky',
      eventTypes: ['loan_application.submitted'],
      handle: async () => {
        calls += 1;
        throw new Error('database briefly unavailable');
      },
      minIdleMs: 0,
      maxDeliveries: 3,
      blockMs: 20,
    });
    await consumer.ensureGroup();
    await publish(l.stream, envelope);
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await consumer.tick());
    expect(results.map((r) => [r.retry, r.dead])).toEqual([
      [1, 0],
      [1, 0],
      [1, 0],
      [0, 1],
    ]);
    expect(calls).toBe(3);
    expect(await pendingOf(l)).toBe(0);
    expect(await t.admin('processed_events').where({ consumer_group: l.group })).toEqual([]);
  });

  it('the production group name is the documented one', () => {
    expect(SUBMISSION_GROUP).toBe('underwriting-cases');
  });
});

describe('review round 1, finding 6: outages, lost groups and dead-letter replay', () => {
  it('while the database is down nothing is claimed or dead-lettered; when it is back the entry is processed once', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const down = /** @type {any} */ ({
      raw: async () => {
        throw refused;
      },
      transaction: async () => {
        throw refused;
      },
    });
    const outage = consumerFor(l, 'consumer-a', { db: down, minIdleMs: 0, maxDeliveries: 2 });
    await outage.ensureGroup();
    await publish(l.stream, envelope);
    for (let i = 0; i < 6; i += 1) expect(await outage.tick()).toEqual({ done: 0, dead: 0, retry: 0 });
    expect(await redis.xlen(outage.dlq)).toBe(0);
    expect(await consumerFor(l, 'consumer-a', { minIdleMs: 0, maxDeliveries: 2 }).tick()).toEqual({
      done: 1,
      dead: 0,
      retry: 0,
    });
    expect(await casesOf(app.id)).toHaveLength(1);
  });

  it('review round 2: transactions failing while select 1 still answers spend no attempt, even for untried entries', async () => {
    const l = lane();
    const subs = [await submitted(), await submitted(), await submitted()];
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const flapping = /** @type {any} */ ({
      raw: (/** @type {string} */ sql) => t.workerDb.raw(sql),
      transaction: async () => {
        throw refused;
      },
    });
    const outage = consumerFor(l, 'consumer-a', { db: flapping, minIdleMs: 0, maxDeliveries: 2 });
    await outage.ensureGroup();
    for (const s of subs) await publish(l.stream, s.envelope);
    for (let i = 0; i < 6; i += 1) expect((await outage.tick()).dead).toBe(0);
    expect(await redis.xlen(outage.dlq)).toBe(0);
    const back = consumerFor(l, 'consumer-a', { minIdleMs: 0, maxDeliveries: 2 });
    expect(await back.tick()).toEqual({ done: 3, dead: 0, retry: 0 });
    for (const s of subs) expect(await casesOf(s.app.id)).toHaveLength(1);
  });

  it('a stream or group that disappeared (Redis restart without persistence) is recreated, not a permanent failure', async () => {
    const l = lane();
    const consumer = consumerFor(l);
    await consumer.ensureGroup();
    await redis.del(l.stream);
    await expect(consumer.tick()).resolves.toEqual({ done: 0, dead: 0, retry: 0 });
    const { app, envelope } = await submitted();
    await publish(l.stream, envelope);
    expect(await consumer.tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toHaveLength(1);
  });

  it('dead-lettered entries can be replayed into the stream (dry run first), and are then processed', async () => {
    const l = lane();
    const { app, envelope } = await submitted();
    const failing = consumerFor(l, 'consumer-a', { maxDeliveries: 0 });
    await failing.ensureGroup();
    await publish(l.stream, envelope);
    expect(await failing.tick()).toEqual({ done: 0, dead: 1, retry: 0 });
    expect(await replayStreamDeadLetters(redis, l.stream, { execute: false })).toEqual({ replayed: 1 });
    expect(await redis.xlen(failing.dlq)).toBe(1);
    expect(await replayStreamDeadLetters(redis, l.stream, { execute: true })).toEqual({ replayed: 1 });
    expect(await redis.xlen(failing.dlq)).toBe(0);
    expect(await consumerFor(l).tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await casesOf(app.id)).toHaveLength(1);
  });
});

describe('a stop signal in the middle of a batch', () => {
  it('finishes the entry in hand; the next consumer handles the rest, each exactly once', async () => {
    const l = lane();
    const events = [await submitted(), await submitted(), await submitted()];
    for (const e of events) await publish(l.stream, e.envelope);
    const stopping = new AbortController();
    const first = consumerFor(l, 'consumer-a', {
      signal: stopping.signal,
      hooks: { beforeCommit: () => stopping.abort() },
    });
    await first.ensureGroup();
    expect(await first.tick()).toEqual({ done: 1, dead: 0, retry: 0 });
    expect(await pendingOf(l)).toBe(2);

    const next = consumerFor(l, 'consumer-b', { minIdleMs: 0 });
    expect(await next.tick()).toEqual({ done: 2, dead: 0, retry: 0 });
    expect(await pendingOf(l)).toBe(0);
    for (const e of events) expect(await casesOf(e.app.id)).toHaveLength(1);
  });
});
