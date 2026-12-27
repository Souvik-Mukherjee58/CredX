// Requests whose answer never arrived, or that met another at the same moment: the retry gets the first answer, and nothing
// is reported as a failure of the server or lost.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { bearer, unique, seedLending, createApplication } from '../helpers/harness.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';
import { createRelay, enqueue } from '../../src/platform/outbox.js';
import { redisStreamSink } from '../../src/platform/outbox-sink.js';
import { inOrgTx } from '../../src/platform/db.js';

let w, t, o, server, port;
beforeAll(async () => {
  w = await createUnderwritingWorld();
  ({ t, o } = w);
  server = t.app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = server.address().port;
});
afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await t.close();
});

const open = (path, headers, body) => {
  const req = http.request({
    host: '127.0.0.1',
    port,
    path,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
  });
  const answer = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          code: JSON.parse(text).error?.code,
          message: JSON.parse(text).error?.message,
          replayed: res.headers['idempotent-replayed'],
        }),
      );
    });
    req.on('error', reject);
  });
  answer.catch(() => undefined);
  req.end(JSON.stringify(body));
  return { req, answer };
};

/** First attempt waits on a row lock, its connection drops, the retry with the same key follows, then the lock goes. */
async function lostThenRetried(lock, path, headers, body) {
  const tx = await t.admin.transaction();
  await lock(tx);
  const first = open(path, headers, body);
  await sleep(400);
  first.req.destroy();
  await sleep(200);
  const second = open(path, headers, body);
  await sleep(400);
  await tx.rollback();
  return second.answer;
}

it('the retry of a submit whose connection dropped is a replay or "in progress", not someone else', async () => {
  const seed = await seedLending(t.api(), o.token, 'RETRY1234F');
  const app = await createApplication(t.api(), o.token, seed);
  const headers = { ...bearer(o.token), 'if-match': '"1"', 'idempotency-key': randomUUID() };
  const res = await lostThenRetried(
    (tx) => tx('loan_applications').where({ id: app.id }).forUpdate().first(),
    `/api/v1/loan-applications/${app.id}/actions/submit`,
    headers,
    {},
  );
  expect(res).toMatchObject({ status: 200, replayed: 'true' });
  expect(await w.appStatus(app.id)).toBe('SUBMITTED');
});

it('the retry of a borrower create whose connection dropped does not say the PAN already exists', async () => {
  const seen = [];
  for (let i = 0; i < 8; i += 1) {
    const headers = { ...bearer(o.token), 'idempotency-key': randomUUID() };
    const body = {
      type: 'INDIVIDUAL',
      fullName: 'Retry Example',
      dateOfBirth: '1990-01-01',
      pan: `RETRY567${i}F`,
      employmentType: 'SALARIED',
    };
    const res = await lostThenRetried(
      (tx) => tx('organizations').where({ id: o.orgId }).forUpdate().first(),
      '/api/v1/borrowers',
      headers,
      body,
    );
    seen.push(`${res.status} ${res.code ?? ''} ${res.message ?? ''}`);
  }
  expect(seen.some((x) => x.includes('DUPLICATE'))).toBe(false);
}, 30_000);

it('two invitations of one person at once: no 500', async () => {
  const seen = [];
  for (let i = 0; i < 5; i += 1) {
    const email = `twice-${unique()}@example.com`;
    const rs = await Promise.all(
      [1, 2].map(() =>
        t.api().post('/api/v1/auth/invitations').set(bearer(o.token)).send({ email, role: 'AUDITOR' }),
      ),
    );
    seen.push(rs.map((r) => `${r.status} ${r.body.error?.code ?? ''}`));
  }
  expect(seen.flat().some((s) => s.startsWith('500'))).toBe(false);
});

it.each([
  'BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.',
  'NOREPLICAS Not enough good replicas to write.',
  'NOAUTH Authentication required.',
])('a Redis that refuses every write (%s) never dead-letters an event', async (message) => {
  const id = randomUUID();
  await t.admin('outbox_events').whereNull('published_at').update({ published_at: new Date() });
  await inOrgTx(t.stores.db, o.orgId, (tx) =>
    enqueue(tx, o.orgId, {
      aggregateType: 'loan_application',
      aggregateId: id,
      eventType: 'loan_application.submitted',
      topic: 'lost-answers',
      payload: {},
    }),
  );
  const redis = { xadd: () => Promise.reject(Object.assign(new Error(message), { name: 'ReplyError' })) };
  let now = Date.now() + 1000;
  const relay = createRelay({
    db: t.workerDb,
    sink: redisStreamSink(/** @type {any} */ (redis), 'lost-answers:'),
    owner: randomUUID(),
    now: () => new Date(now),
  });
  for (let i = 0; i < 8; i += 1) {
    await relay.tick();
    now += 6 * 60_000;
  }
  const dead = await t.admin('outbox_dead_letters').where({ aggregate_id: id });
  await t.admin('outbox_events').where({ aggregate_id: id }).delete();
  expect(dead).toHaveLength(0);
});

it('a document is never added to a borrower deleted during the upload', async () => {
  let bad = 0;
  const seen = {};
  for (let i = 0; i < 12; i += 1) {
    const { borrower } = await seedLending(t.api(), o.token, `DELUP${1000 + i}F`);
    const up = t
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', Buffer.from(`a,b\n${i},${'x'.repeat(200_000)}`), 'a.csv')
      .then((r) => r);
    await sleep(5 + i * 4);
    const del = await t
      .api()
      .delete(`/api/v1/borrowers/${borrower.id}`)
      .set(bearer(o.token))
      .set('If-Match', '"1"');
    const u = await up;
    seen[`${u.status}/${del.status}`] = (seen[`${u.status}/${del.status}`] ?? 0) + 1;
    const d = await t.admin('documents').where({ borrower_id: borrower.id }).first();
    const b = await t.admin('borrowers').where({ id: borrower.id }).first();
    if (d && b.deleted_at && d.created_at > b.deleted_at) bad += 1;
  }
  expect(bad).toBe(0);
});

it('the PDF with an attached file and no /Type is refused by the API', async () => {
  const { borrower } = await seedLending(t.api(), o.token, 'EMBED1234F');
  const pdf = `%PDF-1.5\n1 0 obj << /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(evil.exe) 4 0 R] >> >> >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] >> endobj\n4 0 obj << /Type /Filespec /F (evil.exe) /EF << /F 5 0 R >> >> endobj\n5 0 obj << /Length 9 >>\nstream\nMZpayload\nendstream endobj\ntrailer << /Root 1 0 R >>\n%%EOF`;
  const r = await t
    .api()
    .post(`/api/v1/borrowers/${borrower.id}/documents`)
    .set(bearer(o.token))
    .attach('file', Buffer.from(pdf), 'a.pdf');
  expect(r.status).toBe(400);
});

it('a .csv that is not UTF-8 text is refused', async () => {
  const { borrower } = await seedLending(t.api(), o.token, 'CSVXX1234F');
  const r = await t
    .api()
    .post(`/api/v1/borrowers/${borrower.id}/documents`)
    .set(bearer(o.token))
    .attach('file', Buffer.from([0xff, 0xfe, 0x2c, 0x81, 0x4d, 0x5a]), 'a.csv');
  expect(r.status).toBe(400);
});
