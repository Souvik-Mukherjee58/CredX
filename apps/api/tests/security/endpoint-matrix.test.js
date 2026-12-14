// Every endpoint, table-driven (quality run 1.4 and 1.5): unknown query parameters, unknown or wrongly typed body
// fields and malformed ids are 400 VALIDATION_FAILED for every route, with a caller allowed to use it; and no
// response of the sweep carries a stack trace or an internal field.
import { PERMISSION_MATRIX, ROLES } from '@credx/contracts/permissions';
import { createTestApp, registerOrg, bearer, addMember } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Record<string, string>} role -> access token */
const tokens = {};
/** Every response body of the sweep, for the stack-trace check. @type {string[]} */
const bodies = [];

const ID = '00000000-0000-7000-8000-000000000000';
const STACK = /\bat [^\s]+ \(?[^)\s]*:\d+:\d+\)?|"stack"|node_modules|\.js:\d+/;

beforeAll(async () => {
  t = await createTestApp();
  const owner = await registerOrg(t.api());
  tokens.ORG_OWNER = owner.token;
  for (const role of ROLES.filter((r) => r !== 'ORG_OWNER'))
    tokens[role] = (await addMember(t.api(), owner.token, role)).token;
});
afterAll(() => t.close());

/** A token allowed to call the route (public routes need none). @param {{ access: string }} r */
function tokenFor(r) {
  if (r.access === 'public') return null;
  if (r.access === 'session') return tokens.ORG_OWNER;
  const role = PERMISSION_MATRIX[r.access]?.[0];
  return role ? tokens[role] : null;
}

/** @param {{ method: string, path: string, access: string }} r @param {{ url?: string, query?: string, body?: unknown }} o */
async function call(r, o = {}) {
  const url = `/api/v1${(o.url ?? r.path).replace('{id}', ID)}${o.query ?? ''}`;
  const token = tokenFor(r);
  let req = t.api()[r.method](url).set('If-Match', '"1"').set('X-CSRF', '1');
  if (token) req = req.set(bearer(token));
  const res = o.body === undefined ? await req : await req.send(o.body);
  bodies.push(res.text ?? '');
  return res;
}

/** @param {import('supertest').Response} res */
const outcome = (res) => ({ status: res.status, code: res.body?.error?.code });
const BAD = { status: 400, code: 'VALIDATION_FAILED' };

describe('endpoint matrix: strict input on every route', () => {
  it('an unknown query parameter is 400 on every route', async () => {
    for (const r of t.routes) {
      const res = await call(r, { query: '?unexpected=1' });
      expect({ route: `${r.method} ${r.path}`, ...outcome(res) }).toEqual({
        route: `${r.method} ${r.path}`,
        ...BAD,
      });
    }
  });

  it('an unknown body field is 400 on every write route with a JSON body', async () => {
    const writes = t.routes.filter((r) => r.method === 'post' || r.method === 'patch');
    for (const r of writes.filter((x) => x.path !== '/borrowers/{id}/documents')) {
      const res = await call(r, { body: { unexpected: true } });
      expect({ route: `${r.method} ${r.path}`, ...outcome(res) }).toEqual({
        route: `${r.method} ${r.path}`,
        ...BAD,
      });
    }
  });

  it('a body of the wrong JSON type is 400 on every write route', async () => {
    const writes = t.routes.filter((r) => r.method === 'post' || r.method === 'patch');
    for (const r of writes.filter((x) => x.path !== '/borrowers/{id}/documents')) {
      const res = await call(r, { body: ['not', 'an', 'object'] });
      expect({ route: `${r.method} ${r.path}`, ...outcome(res) }).toEqual({
        route: `${r.method} ${r.path}`,
        ...BAD,
      });
    }
  });

  it('a malformed id is 400 on every route with an id', async () => {
    for (const r of t.routes.filter((x) => x.path.includes('{id}'))) {
      const res = await call(r, { url: r.path.replace('{id}', 'not-a-uuid') });
      expect({ route: `${r.method} ${r.path}`, ...outcome(res) }).toEqual({
        route: `${r.method} ${r.path}`,
        ...BAD,
      });
    }
  });

  it('malformed JSON is 400 and an over-limit JSON body is 413, both in the error envelope', async () => {
    const login = await t
      .api()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(outcome(login)).toEqual(BAD);
    const big = await t
      .api()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'x'.repeat(1_100_000) }));
    expect(outcome(big)).toEqual({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
    bodies.push(login.text, big.text);
  });

  it('an unknown route is 404 in the error envelope', async () => {
    const res = await t.api().get('/api/v1/no-such-route');
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found.', details: [], requestId: expect.any(String) },
    });
  });

  it('no response of the sweep contains a stack trace, a file path or a "stack" field', () => {
    expect(bodies.length).toBeGreaterThan(80);
    expect(bodies.filter((b) => STACK.test(b))).toEqual([]);
  });
});
