// A store that stops answering without closing its connections (a host that died, a firewall that dropped the flow):
// every request still ends, and a connection that went silent is given up, so the next request gets a working one.
import { addMember, bearer, createTestApp, registerOrg, seedLending } from '../helpers/harness.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { pause } from '../helpers/waits.js';
import { smallPdf } from '../helpers/pdf.js';

const UNAVAILABLE = [503, 'SERVICE_UNAVAILABLE'];
/** @param {import('supertest').Response} res */
const answer = (res) => [res.status, res.body.error?.code];

/** @type {Record<'pg' | 'mongo' | 'redis', Awaited<ReturnType<typeof createTcpProxy>>>} */
let proxy;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {string} */
let borrowerId;
/** @type {string} */
let documentId;

/** @param {string} text */
const upload = (text) =>
  t
    .api()
    .post(`/api/v1/borrowers/${borrowerId}/documents`)
    .set(bearer(o.token))
    .attach('file', smallPdf(text), 'statement.pdf');
const download = () => t.api().get(`/api/v1/documents/${documentId}/content`).set(bearer(o.token));

beforeAll(async () => {
  proxy = {
    pg: await createTcpProxy(String(process.env.DATABASE_URL), 5432),
    mongo: await createTcpProxy(String(process.env.MONGO_URL), 27017),
    redis: await createTcpProxy(String(process.env.REDIS_URL), 6379),
  };
  t = await createTestApp({
    DATABASE_URL: proxy.pg.url(),
    MONGO_URL: proxy.mongo.url(),
    REDIS_URL: proxy.redis.url(),
    DB_POOL_MAX: '2',
    DB_STATEMENT_TIMEOUT_MS: '600',
    DB_LOCK_TIMEOUT_MS: '200',
    DB_POOL_ACQUIRE_TIMEOUT_MS: '500',
    MONGO_SOCKET_TIMEOUT_MS: '1000',
  });
  o = await registerOrg(t.api());
  borrowerId = (await seedLending(t.api(), o.token, 'SLNTX0000Z')).borrower.id;
  documentId = (await upload('first')).body.data.id;
});
afterAll(async () => {
  await Promise.all(Object.values(proxy).map((p) => p.close()));
  await t.close();
});

it('PostgreSQL: requests on silent connections get 503, and the pool works again', async () => {
  proxy.pg.holdRepliesAfter('loan_products');
  const list = () => t.api().get('/api/v1/loan-products').set(bearer(o.token));
  const stuck = await Promise.all([list(), list()]);
  proxy.pg.holdRepliesAfter(null);
  expect(stuck.map(answer)).toEqual([UNAVAILABLE, UNAVAILABLE]);
  expect((await list()).status).toBe(200);
});

it('PostgreSQL: a connection that only waited in the pool for longer than the limit is kept', async () => {
  const pid = async () => (await t.stores.db.raw('select pg_backend_pid() as pid')).rows[0].pid;
  const before = await pid();
  await pause(3_000);
  expect(await pid()).toBe(before);
});

it('MongoDB: an upload that gets no answer ends in 503, and the next one works', async () => {
  proxy.mongo.holdRepliesAfter('documents.chunks');
  const stuck = await upload('second');
  proxy.mongo.holdRepliesAfter(null);
  expect(answer(stuck)).toEqual(UNAVAILABLE);
  expect((await upload('second')).status).toBe(201);
});

it('MongoDB: lost while a document is read, it is an outage and not a damaged document', async () => {
  proxy.mongo.holdRepliesAfter('documents.chunks');
  const reading = download().then((r) => r);
  await pause(300);
  await proxy.mongo.cut();
  proxy.mongo.holdRepliesAfter(null);
  const lost = await reading;
  await proxy.mongo.restore();
  expect(answer(lost)).toEqual(UNAVAILABLE);
});

it('Redis: a silent connection is replaced, so people can log in again', async () => {
  const m = await addMember(t.api(), o.token, 'AUDITOR');
  const login = () =>
    t.api().post('/api/v1/auth/login').send({ email: m.email, password: 'wrong-password-here' });
  expect((await login()).status).toBe(401);
  proxy.redis.holdRepliesAfter('\r\n');
  expect(answer(await login())).toEqual(UNAVAILABLE);
  proxy.redis.holdRepliesAfter(null);
  let status = 503;
  while (status === 503) {
    await pause(200);
    ({ status } = await login());
  }
  expect(status).toBe(401);
});
