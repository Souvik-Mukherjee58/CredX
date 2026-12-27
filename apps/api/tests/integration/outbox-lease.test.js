// Two outbox relays and one event: the lease decides whose outcome counts. Data is SYNTHETIC.
import { createTestApp, registerOrg, bearer, seedLending, createApplication } from '../helpers/harness.js';
import { createRelay, MAX_ATTEMPTS } from '../../src/platform/outbox.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

it('a relay whose lease ran out does not dead-letter an event another relay has published', async () => {
  await t.admin('outbox_events').whereNull('published_at').delete();
  const seed = await seedLending(t.api(), o.token, 'LEASE1234F');
  const app = await createApplication(t.api(), o.token, seed);
  await t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
    .set(bearer(o.token))
    .set('If-Match', '"1"');
  const events = () => t.admin('outbox_events').where({ aggregate_id: app.id });
  await events().update({ publish_attempts: MAX_ATTEMPTS - 1 });
  /** @type {(err: Error) => void} */
  let fail = () => {};
  /** @type {Promise<unknown>} */
  let pass = Promise.resolve();
  const entered = new Promise((resolve) => {
    const slow = createRelay({
      db: t.workerDb,
      owner: 'relay-slow',
      sink: {
        publish: () =>
          new Promise((_resolve, reject) => {
            fail = reject;
            resolve(undefined);
          }),
      },
    });
    pass = slow.tick();
  });
  await entered;
  const now = () => new Date(Date.now() + 31_000); // past the lease of the first
  const quick = createRelay({ db: t.workerDb, owner: 'relay-quick', now, sink: { publish: async () => {} } });
  expect(await quick.tick()).toBe(1);
  fail(new Error('timed out'));
  await pass;
  expect(await t.admin('outbox_dead_letters').where({ aggregate_id: app.id })).toEqual([]);
  expect((await events())[0].published_at).not.toBeNull();
});
