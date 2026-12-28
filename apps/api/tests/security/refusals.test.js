// Every route of the API, one row each: without a token, with a broken token, as a member whose role may do nothing, and
// with another tenant's id, it is refused, and nothing is written. A new route is in the table by itself.
import { randomUUID } from 'node:crypto';
import { addMember, bearer, createTestApp, registerOrg } from '../helpers/harness.js';
import { bodyFor, idFor, seedIds } from '../helpers/tenant.js';

const PUBLIC = [
  'post /auth/invitations/accept',
  'post /auth/login',
  'post /auth/password-reset/confirm',
  'post /auth/refresh',
  'post /auth/register-organization',
];
/** For any signed-in member, about themselves only. */
const SESSION = ['post /auth/logout', 'post /auth/logout-all', 'post /auth/password'];

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let other;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let mine;
/** @type {string} a member of `mine` whose role has no permission */
let nobody;
/** @type {import('../helpers/tenant.js').Ids} */
let ids;

beforeAll(async () => {
  t = await createTestApp();
  other = await registerOrg(t.api());
  mine = await registerOrg(t.api());
  ids = await seedIds(t.api(), other.token);
  const member = await addMember(t.api(), mine.token, 'AUDITOR');
  const role = { id: randomUUID(), organization_id: mine.orgId, name: 'NOBODY' };
  await t.admin('roles').insert(role);
  const membership = { organization_id: mine.orgId, user_id: member.userId };
  await t.admin('memberships').where(membership).update({ role_id: role.id });
  nobody = member.token;
});
afterAll(() => t.close());

/** @param {typeof t.routes[number]} r */
const nameOf = (r) => `${r.method} ${r.path}`;

/** Calls a route with the other tenant's id. @param {typeof t.routes[number]} r @param {Record<string, string>} headers */
async function call(r, headers) {
  const url = `/api/v1${r.path.replace('{id}', idFor(r.path, ids))}`;
  const api = t.api();
  const req = api[r.method](url).set({ 'If-Match': '"1"', 'X-CSRF': '1', ...headers });
  const res = r.method === 'get' || r.method === 'delete' ? await req : await req.send(bodyFor(r.path));
  return `${res.status} ${res.body?.error?.code}`;
}

/** Every audit chain and row version of the other tenant. */
async function stateOfOther() {
  const own = { organization_id: other.orgId };
  const tables = ['borrowers', 'loan_products', 'loan_applications', 'underwriting_cases', 'memberships'];
  const rows = await Promise.all(
    tables.map((n) => t.admin(n).where(own).orderBy('id').select('id', 'version')),
  );
  return { rows, audit: await t.admin('audit_chain_heads').where(own).first('last_seq') };
}

describe('every route refuses whoever may not use it', () => {
  it('no token, a broken token, no permission, another tenant', async () => {
    const before = await stateOfOther();
    const seen = [];
    const expected = [];
    for (const r of t.routes) {
      if (PUBLIC.includes(nameOf(r))) continue;
      const foreign = r.tenantScoped && r.path.includes('{id}');
      const checked = r.access !== 'session';
      seen.push({
        route: nameOf(r),
        noToken: await call(r, {}),
        brokenToken: await call(r, bearer(`${mine.token}x`)),
        noPermission: checked ? await call(r, bearer(nobody)) : 'any member',
        otherTenant: foreign ? await call(r, bearer(mine.token)) : 'no id',
      });
      expected.push({
        route: nameOf(r),
        noToken: '401 UNAUTHENTICATED',
        brokenToken: '401 UNAUTHENTICATED',
        noPermission: checked ? '403 FORBIDDEN' : 'any member',
        otherTenant: foreign ? '404 NOT_FOUND' : 'no id',
      });
    }
    expect(seen).toEqual(expected);
    expect(await stateOfOther()).toEqual(before);
  });

  it('only the listed routes need no token or no permission', () => {
    const having = (/** @type {string} */ access) =>
      t.routes
        .filter((r) => r.access === access)
        .map(nameOf)
        .sort();
    expect(having('public')).toEqual(PUBLIC);
    expect(having('session')).toEqual(SESSION);
    const withId = t.routes.filter((r) => r.path.includes('{id}'));
    expect(withId.filter((r) => !r.tenantScoped).map(nameOf)).toEqual([]);
  });
});
