// Transactional outbox (10 Event architecture, ADR-0020, quality run 2.3). Data is SYNTHETIC.
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  unique,
} from '../helpers/harness.js';
import { Redis } from 'ioredis';
import { redisStreamSink } from '../../src/platform/outbox-sink.js';
import {
  createRelay,
  consume,
  replayDeadLetters,
  backoffMs,
  MAX_ATTEMPTS,
  CLAIM_LOCK,
} from '../../src/platform/outbox.js';
import { signal, lockWaiter } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

/** Moves the clock the relay sees. */
let offsetMs = 0;
const now = () => new Date(Date.now() + offsetMs);
afterEach(() => {
  offsetMs = 0;
});

/** Clears every pending outbox row so each test sees only its own events. */
const drain = () => t.admin('outbox_events').whereNull('published_at').delete();

/** @param {string} pan */
async function submittedApplication(pan) {
  const seed = await seedLending(t.api(), o.token, pan);
  const app = await createApplication(t.api(), o.token, seed);
  const res = await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set(bearer(o.token))
    .set('If-Match', '"1"')
    .send({});
  expect(res.status).toBe(200);
  return app;
}

/** A sink that records what it is given; `fail` makes it throw. */
function recordingSink() {
  /** @type {{ topic: string, key: string, eventId: string, eventType: string }[]} */
  const published = [];
  let fail = false;
  return {
    published,
    setFail: (/** @type {boolean} */ v) => {
      fail = v;
    },
    /** @type {import('../../src/platform/outbox.js').Sink['publish']} */
    async publish(topic, key, env) {
      if (fail) throw new Error('broker unavailable');
      published.push({ topic, key, eventId: env.eventId, eventType: env.eventType });
    },
  };
}

describe('NFR-FIN-07 transactional outbox', () => {
  it('a transition writes its event in the same transaction; a refused transition writes none', async () => {
    await drain();
    const app = await submittedApplication('OUTBA1234F');
    const rows = await t.admin('outbox_events').where({ aggregate_id: app.id });
    expect(rows.map((r) => [r.event_type, r.topic, r.organization_id])).toEqual([
      ['loan_application.submitted', 'credx.loan-applications.v1', o.orgId],
    ]);
    expect(rows[0].payload).toMatchObject({
      applicationId: app.id,
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
    });
    expect(JSON.stringify(rows[0].payload)).not.toMatch(/Asha|OUTBA1234F/);
    const refused = await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({});
    expect(refused.status).toBe(409);
    expect(await t.admin('outbox_events').where({ aggregate_id: app.id })).toHaveLength(1);
  });

  it('the relay publishes in order and marks each event published', async () => {
    await drain();
    const app = await submittedApplication('OUTBB1234F');
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Changed plans' });
    const sink = recordingSink();
    const relay = createRelay({ db: t.workerDb, sink, owner: 'relay-a', now });
    expect(await relay.tick()).toBe(2);
    expect(sink.published.map((p) => p.eventType)).toEqual([
      'loan_application.submitted',
      'loan_application.withdrawn',
    ]);
    expect(sink.published.every((p) => p.key === app.id)).toBe(true);
    const pending = await t.admin('outbox_events').where({ aggregate_id: app.id }).whereNull('published_at');
    expect(pending).toHaveLength(0);
    expect(await relay.tick()).toBe(0);
  });

  it('a relay killed mid-lease: the event is delivered again after the lease, and the consumer applies it once', async () => {
    await drain();
    const app = await submittedApplication('OUTBC1234F');
    /** @type {Map<string, number>} */
    const effects = new Map();
    const group = `test-${unique()}`;
    const consumerSink = {
      /** @type {import('../../src/platform/outbox.js').Sink['publish']} */
      async publish(_topic, _key, env) {
        await consume(t.workerDb, group, env, async () => {
          effects.set(env.eventId, (effects.get(env.eventId) ?? 0) + 1);
        });
      },
    };
    const doomed = createRelay({
      db: t.workerDb,
      sink: consumerSink,
      owner: 'relay-doomed',
      leaseMs: 30_000,
      now,
    });
    const claimed = await doomed.claim();
    expect(claimed.map((r) => r.aggregate_id)).toEqual([app.id]);
    // The doomed relay publishes, then dies before it can mark the row published.
    await consumerSink.publish(claimed[0].topic, claimed[0].aggregate_id, {
      eventId: claimed[0].id,
      eventType: claimed[0].event_type,
      schemaVersion: 1,
      occurredAt: claimed[0].created_at.toISOString(),
      organizationId: claimed[0].organization_id,
      aggregateType: claimed[0].aggregate_type,
      aggregateId: claimed[0].aggregate_id,
      correlationId: null,
      causationId: null,
      producer: 'credx-api',
      payload: claimed[0].payload,
    });
    const survivor = createRelay({ db: t.workerDb, sink: consumerSink, owner: 'relay-survivor', now });
    expect(await survivor.tick()).toBe(0); // the lease still holds
    offsetMs = 31_000;
    expect(await survivor.tick()).toBe(1); // lease expired: delivered again
    expect([...effects.values()]).toEqual([1]); // ...but applied exactly once
    expect(await t.admin('processed_events').where({ consumer_group: group })).toHaveLength(1);
  });

  it('a failing sink retries with backoff, blocks later events of the aggregate, then dead-letters', async () => {
    await drain();
    const app = await submittedApplication('OUTBD1234F');
    const sink = recordingSink();
    sink.setFail(true);
    // The clock readings the relay took: the backoff is measured from the relay's own clock, never from this test's.
    /** @type {number[]} */
    const readings = [];
    const clock = () => {
      const at = now();
      readings.push(at.getTime());
      return at;
    };
    const relay = createRelay({ db: t.workerDb, sink, owner: 'relay-f', now: clock });
    expect(await relay.tick()).toBe(0);
    let row = await t.admin('outbox_events').where({ aggregate_id: app.id }).first();
    expect(row.publish_attempts).toBe(1);
    expect(row.last_error).toBe('broker unavailable');
    expect(readings.map((at) => at + backoffMs(1))).toContain(row.next_attempt_at.getTime());
    expect(await relay.tick()).toBe(0); // not due yet: no attempt
    row = await t.admin('outbox_events').where({ aggregate_id: app.id }).first();
    expect(row.publish_attempts).toBe(1);
    for (let i = 2; i <= MAX_ATTEMPTS; i += 1) {
      offsetMs += backoffMs(i - 1) + 1000;
      await relay.tick();
    }
    expect(await t.admin('outbox_events').where({ aggregate_id: app.id })).toHaveLength(0);
    const dead = await t.admin('outbox_dead_letters').where({ aggregate_id: app.id }).first();
    expect([dead.publish_attempts, dead.event_type]).toEqual([MAX_ATTEMPTS, 'loan_application.submitted']);
  });

  it('backoff doubles from one second and is capped at five minutes', () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([1000, 2000, 4000, 8000]);
    expect(backoffMs(20)).toBe(5 * 60 * 1000);
  });

  it('replay is a dry run by default, tenant-scoped, and puts events back once with --execute', async () => {
    const other = await registerOrg(t.api());
    const mine = await t
      .admin('outbox_dead_letters')
      .where({ organization_id: o.orgId })
      .whereNull('replayed_at');
    expect(mine.length).toBeGreaterThan(0);
    const dry = await replayDeadLetters(t.stores.db, o.orgId, { execute: false });
    expect(dry.ids.sort()).toEqual(mine.map((r) => r.id).sort());
    expect(await t.admin('outbox_events').whereIn('id', dry.ids)).toHaveLength(0);
    expect((await replayDeadLetters(t.stores.db, other.orgId, { execute: true })).ids).toEqual([]);
    const done = await replayDeadLetters(t.stores.db, o.orgId, { execute: true });
    expect(done.ids.sort()).toEqual(dry.ids.sort());
    expect(await t.admin('outbox_events').whereIn('id', done.ids)).toHaveLength(done.ids.length);
    expect((await replayDeadLetters(t.stores.db, o.orgId, { execute: true })).ids).toEqual([]);
    const sink = recordingSink();
    expect(await createRelay({ db: t.workerDb, sink, owner: 'relay-r', now }).tick()).toBe(done.ids.length);
  });

  it('a failure blocks later events of the same aggregate and releases their lease; non-Error throws are recorded', async () => {
    await drain();
    const app = await submittedApplication('OUTBE1234F');
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Changed plans' });
    const sink = {
      /** @type {import('../../src/platform/outbox.js').Sink['publish']} */
      async publish() {
        throw 'not an Error object'; // eslint-free way to model a library that throws a string
      },
    };
    expect(await createRelay({ db: t.workerDb, sink, owner: 'relay-s', now }).tick()).toBe(0);
    const rows = await t.admin('outbox_events').where({ aggregate_id: app.id }).orderBy('created_at');
    expect(rows.map((r) => [r.event_type, r.publish_attempts, r.last_error, r.lease_owner])).toEqual([
      ['loan_application.submitted', 1, 'publish failed', null],
      ['loan_application.withdrawn', 0, null, null],
    ]);
  });
});

describe('the event store cannot be reached', () => {
  it('however long that lasts, events wait with their attempts intact and are published when it returns', async () => {
    await drain();
    const apps = [await submittedApplication('OUTAG1234F'), await submittedApplication('OUTAG1235F')];
    const ids = apps.map((a) => a.id);
    await t
      .admin('outbox_events')
      .whereIn('aggregate_id', ids)
      .update({ publish_attempts: MAX_ATTEMPTS - 1 });
    // Nothing listens on this port.
    const redis = new Redis('redis://127.0.0.1:6399/1', { maxRetriesPerRequest: 1 });
    redis.on('error', () => undefined);
    try {
      const relay = createRelay({ db: t.workerDb, sink: redisStreamSink(redis), owner: 'relay-u', now });
      expect(await relay.tick()).toBe(0);
    } finally {
      redis.disconnect();
    }
    const rows = await t.admin('outbox_events').whereIn('aggregate_id', ids);
    expect(rows.map((r) => [r.publish_attempts, r.lease_owner])).toEqual([
      [MAX_ATTEMPTS - 1, null],
      [MAX_ATTEMPTS - 1, null],
    ]);
    const sink = recordingSink();
    expect(await createRelay({ db: t.workerDb, sink, owner: 'relay-v', now }).tick()).toBe(2);
  });
});

describe('G2-F-02 per-aggregate order across retries and dead letters', () => {
  /** Event types of one aggregate in the order the sink received them. @param {ReturnType<typeof recordingSink>} sink @param {string} id */
  const typesFor = (sink, id) => sink.published.filter((p) => p.key === id).map((p) => p.eventType);

  /** A submitted then withdrawn application: two events of one aggregate. @param {string} pan */
  async function twoEvents(pan) {
    const app = await submittedApplication(pan);
    const res = await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Changed plans' });
    expect(res.status).toBe(200);
    return app;
  }

  it('a later event is never published while an earlier one waits for its retry', async () => {
    await drain();
    const app = await twoEvents('ORDRA0000Z');
    const sink = recordingSink();
    sink.setFail(true);
    await createRelay({ db: t.workerDb, sink, owner: 'relay-o1', now }).tick();
    sink.setFail(false);
    // The first event is in backoff; the second is due, but must wait behind it.
    expect(await createRelay({ db: t.workerDb, sink, owner: 'relay-o2', now }).tick()).toBe(0);
    expect(typesFor(sink, app.id)).toEqual([]);
    offsetMs = backoffMs(1) + 1000;
    await createRelay({ db: t.workerDb, sink, owner: 'relay-o3', now }).tick();
    expect(typesFor(sink, app.id)).toEqual(['loan_application.submitted', 'loan_application.withdrawn']);
  });

  it('a later event waits while an earlier one is dead-lettered, and follows it after the replay', async () => {
    await drain();
    const app = await twoEvents('ORDRB0000Z');
    const first = await t
      .admin('outbox_events')
      .where({ aggregate_id: app.id })
      .orderBy([{ column: 'created_at' }, { column: 'id' }])
      .first();
    await t
      .admin('outbox_events')
      .where({ id: first.id })
      .update({ publish_attempts: MAX_ATTEMPTS - 1 });
    const sink = recordingSink();
    sink.setFail(true);
    await createRelay({ db: t.workerDb, sink, owner: 'relay-d1', now }).tick();
    expect(
      await t.admin('outbox_dead_letters').where({ id: first.id }).whereNull('replayed_at'),
    ).toHaveLength(1);
    sink.setFail(false);
    offsetMs = backoffMs(MAX_ATTEMPTS) + 1000;
    await createRelay({ db: t.workerDb, sink, owner: 'relay-d2', now }).tick();
    expect(typesFor(sink, app.id)).toEqual([]);
    await replayDeadLetters(t.stores.db, o.orgId, { execute: true });
    await createRelay({ db: t.workerDb, sink, owner: 'relay-d3', now }).tick();
    expect(typesFor(sink, app.id)).toEqual(['loan_application.submitted', 'loan_application.withdrawn']);
  });
});

describe('R2-F-04 claims are serialized across relays', () => {
  it('a second relay waits while a claim is in flight, then sees its leases and keeps per-aggregate order', async () => {
    await drain();
    const app = await submittedApplication('ORDRC0000Z');
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
      .set(bearer(o.token))
      .set('If-Match', '"2"')
      .send({ reason: 'Changed plans' });
    const first = await t
      .admin('outbox_events')
      .where({ aggregate_id: app.id })
      .orderBy([{ column: 'created_at' }, { column: 'id' }])
      .first();
    // Relay A's claim in flight: it holds the claim lock and has leased (uncommitted) the first event only.
    const aHolds = signal();
    const releaseA = signal();
    // Relay A stands in for credx_outbox_claim, so it runs with the claim function's platform scope.
    const aDone = t.admin.transaction(async (tx) => {
      await tx.raw('SELECT pg_advisory_xact_lock(?)', [CLAIM_LOCK]);
      await tx('outbox_events')
        .where({ id: first.id })
        .update({ lease_owner: 'relay-a', lease_until: new Date(Date.now() + 60_000) });
      aHolds.fire();
      await releaseA.fired;
    });
    await aHolds.fired;
    const sink = recordingSink();
    let bFinished = false;
    const bTick = createRelay({ db: t.workerDb, sink, owner: 'relay-b', now })
      .tick()
      .then((n) => {
        bFinished = true;
        return n;
      });
    await lockWaiter(t.admin, ['advisory']); // B is blocked on A's claim lock, wherever the machine's speed
    expect(bFinished).toBe(false); // B waits for A's claim to commit
    releaseA.fire();
    await aDone;
    await bTick;
    // B saw A's lease on the first event, so it did not publish the second one ahead of it.
    expect(sink.published.filter((p) => p.key === app.id)).toEqual([]);
  });
});
