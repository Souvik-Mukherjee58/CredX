// Requests no route can read: the caller's mistake gets a 4xx in the error envelope, never a 500, and an upload that is
// too large gets its answer on a real connection.
import http from 'node:http';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  addMember,
  unique,
  inviteToken,
  PASSWORD,
} from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {http.Server} */
let server;
/** @type {number} */
let port;
beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  server = t.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
});
afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await t.close();
});

/** @param {string} path @param {Record<string, string>} headers @param {string} [body] @returns {Promise<{ status: number | undefined, body: any }>} */
const send = (path, headers, body) =>
  new Promise((resolve, reject) => {
    const method = body === undefined ? 'GET' : 'POST';
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body);
  });

describe('a request that cannot be read', () => {
  const login = JSON.stringify({ email: 'a@example.com', password: 'x' });
  const json = { 'content-type': 'application/json' };
  it.each([
    ['an unknown charset', '/api/v1/auth/login', { 'content-type': 'application/json; charset=foo' }, login],
    ['an unknown content encoding', '/api/v1/auth/login', { ...json, 'content-encoding': 'foo' }, login],
    ['a body that is not gzip', '/api/v1/auth/login', { ...json, 'content-encoding': 'gzip' }, login],
    ['a path that does not decode', '/api/v1/borrowers/%E0%A4%A', {}, undefined],
  ])('%s is 400', async (_name, path, headers, body) => {
    const res = await send(path, /** @type {Record<string, string>} */ (headers), body);
    expect([res.status, res.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});

it('an upload over the limit gets its 400, not a cut connection', async () => {
  const { borrower } = await seedLending(t.api(), o.token, 'OVERS1234F');
  const statuses = [];
  for (const megabytes of [21, 40, 40, 80, 80, 80]) {
    const form = new FormData();
    form.append('file', new Blob([Buffer.alloc(megabytes * 1024 * 1024, 32)]), 'statement.pdf');
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/borrowers/${borrower.id}/documents`, {
      method: 'POST',
      headers: bearer(o.token),
      body: form,
    });
    statuses.push(res.status);
  }
  expect(statuses).toEqual([400, 400, 400, 400, 400, 400]);
}, 60_000);

it('an id means the same in capitals: no one changes their own membership', async () => {
  const other = await addMember(t.api(), o.token, 'ORG_OWNER');
  const { version } = await t.admin('memberships').where({ user_id: other.userId }).first();
  const res = await t
    .api()
    .patch(`/api/v1/users/${other.userId.toUpperCase()}/role`)
    .set(bearer(other.token))
    .set('If-Match', `"${version}"`)
    .send({ role: 'AUDITOR' });
  expect([res.status, res.body.error.message]).toEqual([422, 'You cannot change your own membership.']);
});

it('a new person can accept the invitations of two organizations at once', async () => {
  const second = await registerOrg(t.api());
  for (let i = 0; i < 4; i += 1) {
    const email = `both-${unique()}@example.com`;
    const tokens = [];
    for (const { token } of [o, second])
      tokens.push(
        inviteToken(
          await t.api().post('/api/v1/auth/invitations').set(bearer(token)).send({ email, role: 'AUDITOR' }),
        ),
      );
    const answers = await Promise.all(
      tokens.map((token) =>
        t
          .api()
          .post('/api/v1/auth/invitations/accept')
          .send({ token, fullName: 'Both Example', password: PASSWORD }),
      ),
    );
    expect(answers.map((r) => r.status)).toEqual([201, 201]);
  }
});
