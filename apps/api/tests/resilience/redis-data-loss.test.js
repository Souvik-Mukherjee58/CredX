// Redis loses its data (or only its last writes) after the relay marked events as published and before the consumer
// handled them. The consumer notices another Redis run, or a missing marker, and the outbox publishes again what its
// group never processed: every submitted application still gets exactly one case.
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
import { createSubmissionConsumer } from '../../src/modules/underwriting/index.js';
import { APPLICATION_TOPIC } from '../../src/modules/loan-applications/index.js';
import { inOrgTx } from '../../src/platform/db.js';
import { verifyChain } from '../../src/modules/audit/index.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {import('ioredis').Redis} */
let redis;
const prefix = `test-${unique()}:`;
const stream = `${prefix}${APPLICATION_TOPIC}`;
const group = `uw-test-${unique()}`;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  redis = t.stores.redis.duplicate();
  // Events of earlier test files belong to no consumer here.
  await t.admin('outbox_events').whereNot({ organization_id: o.orgId }).delete();
});
afterAll(async () => {
  redis.disconnect();
  await t.close();
});

const consumer = () =>
  createSubmissionConsumer({
    db: t.workerDb,
    redis,
    consumer: 'consumer-a',
    service: t.modules.services.underwriting,
    prefix,
    group,
    recoverLost: true,
    blockMs: 20,
    minIdleMs: 50,
  });
const relay = () => createRelay({ db: t.workerDb, sink: redisStreamSink(redis, prefix), owner: 'relay-a' });

async function submitted() {
  const tail = String(Math.floor(Math.random() * 10_000)).padStart(4, '0');
  const seed = await seedLending(t.api(), o.token, `REDLS${tail}Z`);
  const app = await createApplication(t.api(), o.token, seed);
  const res = await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set({ ...bearer(o.token), 'If-Match': '"1"' })
    .send({});
  expect(res.status).toBe(200);
  return app.id;
}

const casesOf = (/** @type {string} */ id) => t.admin('underwriting_cases').where({ application_id: id });
const unpublished = async () =>
  (await t.admin('outbox_events').where({ organization_id: o.orgId }).whereNull('published_at')).length;
const forget = async () => redis.del(await redis.keys(`${prefix}*`));

/** One pass of the consumer, of the relay, and of the consumer again. @param {ReturnType<typeof consumer>} c */
async function settle(c) {
  await c.tick();
  await relay().tick();
  await c.tick();
}

describe('Redis loses its data', () => {
  it('an event published but not yet handled is published again and gets its one case', async () => {
    const c = consumer();
    await c.ensureGroup();
    await settle(c); // the consumer has seen this Redis
    const handled = await submitted();
    await settle(c);
    expect(await casesOf(handled)).toHaveLength(1);

    const lost = await submitted();
    await relay().tick();
    expect(await unpublished()).toBe(0);
    await forget();

    await settle(c);
    await settle(c);
    expect(await casesOf(lost)).toHaveLength(1);
    expect(await casesOf(handled)).toHaveLength(1);
    expect(await unpublished()).toBe(0);
    const verified = await inOrgTx(t.stores.db, o.orgId, (tx) => verifyChain(tx, o.orgId));
    expect(verified.valid).toBe(true);
  });

  it('a restart that lost only its last writes counts too, and nothing is requeued twice', async () => {
    const c = consumer();
    await c.tick();
    const lost = await submitted();
    await relay().tick();
    const [[last]] = await redis.xrevrange(stream, '+', '-', 'COUNT', 1);
    await redis.xdel(stream, last);
    await c.tick();
    expect(await casesOf(lost)).toHaveLength(0);

    await redis.set(`${stream}:run:${group}`, 'the run before the restart');
    await settle(c);
    expect(await casesOf(lost)).toHaveLength(1);
    await c.tick();
    expect(await unpublished()).toBe(0);
  });

  it('an event in the dead letters waits for a person; a restart does not put it back', async () => {
    const id = await submitted();
    await relay().tick();
    const [[entry, fields]] = await redis.xrevrange(stream, '+', '-', 'COUNT', 1);
    await redis.xadd(`${stream}:dlq`, '*', 'sourceId', entry, 'group', group, 'reason', 'test', ...fields);
    await redis.xdel(stream, entry);
    await redis.set(`${stream}:run:${group}`, 'the run before the restart');
    await consumer().tick();
    expect(await unpublished()).toBe(0);
    expect(await casesOf(id)).toHaveLength(0);
  });
});

describe('Redis restarts between the publish of an event and the record of it', () => {
  it('the event is published again, though the relay then says it was published', async () => {
    const c = consumer();
    await c.tick();
    await relay().tick();
    const id = await submitted();
    const sink = redisStreamSink(redis, prefix);
    const interrupted = createRelay({
      db: t.workerDb,
      owner: 'relay-a',
      sink: {
        async publish(topic, key, envelope) {
          await sink.publish(topic, key, envelope);
          await forget(); // the entry is lost, and the consumer meets the new run before the relay goes on
          await c.tick();
        },
      },
    });
    await interrupted.tick();
    await settle(c);
    expect(await casesOf(id)).toHaveLength(1);
  });
});
