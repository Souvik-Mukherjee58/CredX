// PA-F-26 check order and PA-F-29 member reactivation (authorization.md rules 4, 7, 8, 9 and "Check order").
import { createTestApp, registerOrg, bearer, addMember, PASSWORD } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let owner;

beforeAll(async () => {
  t = await createTestApp();
  owner = await registerOrg(t.api());
});
afterAll(() => t.close());

/** @param {string} token @param {string} userId @returns {Promise<{ version: number, status: string }>} */
async function member(token, userId) {
  const list = await t.api().get('/api/v1/users?limit=100').set(bearer(token));
  return list.body.data.find((/** @type {{ userId: string }} */ m) => m.userId === userId);
}

/** @param {string} token @param {string} userId @param {'deactivate' | 'reactivate'} verb @param {number} version */
const act = (token, userId, verb, version) =>
  t.api().post(`/api/v1/users/${userId}/${verb}`).set(bearer(token)).set('If-Match', `"${version}"`);

/** @param {string} orgId */
const auditActions = async (orgId) =>
  (await t.stores.db('audit_events').where({ organization_id: orgId }).select('action')).map((r) => r.action);

describe('PA-F-26 check order for member changes', () => {
  it('PA-F-26 an ORG_ADMIN acting on itself gets 422 even with a stale version (self before grant and version)', async () => {
    const admin = await addMember(t.api(), owner.token, 'ORG_ADMIN');
    for (const verb of /** @type {const} */ (['deactivate', 'reactivate'])) {
      const res = await act(admin.token, admin.userId, verb, 999);
      expect([verb, res.status, res.body.error.code]).toEqual([verb, 422, 'BUSINESS_RULE_VIOLATION']);
    }
    const role = await t
      .api()
      .patch(`/api/v1/users/${admin.userId}/role`)
      .set(bearer(admin.token))
      .set('If-Match', '"999"')
      .send({ role: 'AUDITOR' });
    expect(role.status).toBe(422);
  });

  it('PA-F-26 grant table (403) is checked before the version (409)', async () => {
    const admin = await addMember(t.api(), owner.token, 'ORG_ADMIN');
    const res = await act(admin.token, owner.session.user.id, 'deactivate', 999);
    expect([res.status, res.body.error.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('PA-F-26 a missing If-Match is 412 and a stale one 409 once the grant table allows the change', async () => {
    const analyst = await addMember(t.api(), owner.token, 'CREDIT_ANALYST');
    const missing = await t.api().post(`/api/v1/users/${analyst.userId}/deactivate`).set(bearer(owner.token));
    expect(missing.status).toBe(412);
    expect((await act(owner.token, analyst.userId, 'deactivate', 999)).status).toBe(409);
  });
});

describe('PA-F-24 maker-checker separation (safest option)', () => {
  it('PA-F-24 an ORG_ADMIN cannot invite or promote to SENIOR_UNDERWRITER; an ORG_OWNER can', async () => {
    const admin = await addMember(t.api(), owner.token, 'ORG_ADMIN');
    const invite = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(admin.token))
      .send({ email: 'checker@example.com', role: 'SENIOR_UNDERWRITER' });
    expect([invite.status, invite.body.error.code]).toEqual([403, 'FORBIDDEN']);
    const uw = await addMember(t.api(), owner.token, 'UNDERWRITER');
    const v = (await member(owner.token, uw.userId)).version;
    const promote = await t
      .api()
      .patch(`/api/v1/users/${uw.userId}/role`)
      .set(bearer(admin.token))
      .set('If-Match', `"${v}"`)
      .send({ role: 'SENIOR_UNDERWRITER' });
    expect(promote.status).toBe(403);
    const byOwner = await t
      .api()
      .patch(`/api/v1/users/${uw.userId}/role`)
      .set(bearer(owner.token))
      .set('If-Match', `"${v}"`)
      .send({ role: 'SENIOR_UNDERWRITER' });
    expect(byOwner.status).toBe(200);
  });
});

describe('PA-F-29 member reactivation', () => {
  it('PA-F-29 an owner reactivates a deactivated member; the member signs in again with the same role', async () => {
    const m = await addMember(t.api(), owner.token, 'CREDIT_ANALYST');
    const before = await member(owner.token, m.userId);
    expect((await act(owner.token, m.userId, 'deactivate', before.version)).status).toBe(200);
    const deactivated = await member(owner.token, m.userId);
    const res = await act(owner.token, m.userId, 'reactivate', deactivated.version);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'ACTIVE',
      role: 'CREDIT_ANALYST',
      version: deactivated.version + 1,
    });
    expect(res.headers.etag).toBe(`"${deactivated.version + 1}"`);
    // No session is restored: the old access token carries the pre-deactivation role version.
    expect((await t.api().get('/api/v1/borrowers').set(bearer(m.token))).status).toBe(401);
    const login = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: m.email, password: PASSWORD, organizationSlug: owner.slug });
    expect([login.status, login.body.data.role]).toEqual([200, 'CREDIT_ANALYST']);
    expect(await auditActions(owner.orgId)).toContain('user.reactivated');
  });

  it('PA-F-29 reactivating an active member is 409 INVALID_STATE_TRANSITION and changes nothing', async () => {
    const m = await addMember(t.api(), owner.token, 'AUDITOR');
    const before = await member(owner.token, m.userId);
    const res = await act(owner.token, m.userId, 'reactivate', before.version);
    expect([res.status, res.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
    expect((await member(owner.token, m.userId)).version).toBe(before.version);
  });

  it('PA-F-29 an ORG_ADMIN cannot reactivate a member whose role it cannot grant (403)', async () => {
    const admin = await addMember(t.api(), owner.token, 'ORG_ADMIN');
    const risk = await addMember(t.api(), owner.token, 'RISK_MANAGER');
    const v = (await member(owner.token, risk.userId)).version;
    expect((await act(owner.token, risk.userId, 'deactivate', v)).status).toBe(200);
    const res = await act(admin.token, risk.userId, 'reactivate', v + 1);
    expect(res.status).toBe(403);
    expect((await member(owner.token, risk.userId)).status).toBe('DEACTIVATED');
  });

  it('PA-F-29 roles without users:manage get 403', async () => {
    const analyst = await addMember(t.api(), owner.token, 'CREDIT_ANALYST');
    const target = await addMember(t.api(), owner.token, 'AUDITOR');
    const v = (await member(owner.token, target.userId)).version;
    expect((await act(analyst.token, target.userId, 'reactivate', v)).status).toBe(403);
  });

  it("NFR-SEC-01 another tenant cannot reactivate this tenant's member (404) and nothing changes", async () => {
    const m = await addMember(t.api(), owner.token, 'UNDERWRITER');
    const v = (await member(owner.token, m.userId)).version;
    expect((await act(owner.token, m.userId, 'deactivate', v)).status).toBe(200);
    const other = await registerOrg(t.api());
    const res = await act(other.token, m.userId, 'reactivate', v + 1);
    expect([res.status, res.body.error.code]).toEqual([404, 'NOT_FOUND']);
    expect((await member(owner.token, m.userId)).status).toBe('DEACTIVATED');
    expect(await auditActions(other.orgId)).not.toContain('user.reactivated');
  });
});
