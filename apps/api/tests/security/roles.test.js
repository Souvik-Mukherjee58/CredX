// FR-IAM-05, FR-IAM-07, FR-IAM-12 role negatives, grant table and invitation acceptance (13 Mandatory suites).
import { PERMISSION_MATRIX, ROLES } from '@credx/contracts/permissions';
import {
  createTestApp,
  registerOrg,
  bearer,
  addMember,
  inviteToken,
  unique,
  PASSWORD,
  refreshCookie,
} from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {any} */
let owner;
/** @type {Record<string, any>} */
const members = {};

beforeAll(async () => {
  t = await createTestApp();
  owner = await registerOrg(t.api());
  members.ORG_OWNER = { token: owner.token, userId: owner.session.user.id };
  for (const role of ROLES.filter((r) => r !== 'ORG_OWNER'))
    members[role] = await addMember(t.api(), owner.token, role);
});
afterAll(() => t.close());

/** @param {string} userId */
async function memberVersion(userId) {
  const list = await t.api().get('/api/v1/users?limit=100').set(bearer(owner.token));
  return list.body.data.find((/** @type {any} */ m) => m.userId === userId).version;
}

describe('FR-IAM-07 route table and role negatives', () => {
  it('FR-IAM-07 every non-public route requires authentication and every tenant route names a catalogue permission', async () => {
    for (const r of t.routes.filter((x) => x.access !== 'public')) {
      const agent = t.api();
      const res = await agent[r.method](
        `/api/v1${r.path.replace('{id}', '00000000-0000-7000-8000-000000000000')}`,
      );
      expect({ route: r.path, status: res.status }).toEqual({ route: r.path, status: 401 });
      if (r.access !== 'session') expect(Object.keys(PERMISSION_MATRIX)).toContain(r.access);
    }
    const publics = t.routes
      .filter((x) => x.access === 'public')
      .map((x) => x.path)
      .sort();
    expect(publics).toEqual([
      '/auth/invitations/accept',
      '/auth/login',
      '/auth/password-reset/confirm',
      '/auth/refresh',
      '/auth/register-organization',
    ]);
  });

  it("FR-IAM-07 every role without a route's permission gets 403", async () => {
    let checked = 0;
    for (const role of ROLES) {
      for (const r of t.routes.filter((x) => x.access !== 'public' && x.access !== 'session')) {
        if (PERMISSION_MATRIX[r.access].includes(role)) continue;
        const url = `/api/v1${r.path.replace('{id}', '00000000-0000-7000-8000-000000000000')}`;
        const res = await t.api()[r.method](url).set(bearer(members[role].token)).send({});
        expect({ role, route: `${r.method} ${r.path}`, status: res.status }).toEqual({
          role,
          route: `${r.method} ${r.path}`,
          status: 403,
        });
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});

describe('FR-IAM-12 system-role grant table', () => {
  it.each(['ORG_OWNER', 'ORG_ADMIN', 'RISK_MANAGER'])(
    'FR-IAM-12 ORG_ADMIN inviting %s gets 403 and writes nothing',
    async (role) => {
      const before = await t
        .admin('invitations')
        .where({ organization_id: owner.orgId })
        .count({ n: '*' })
        .first();
      for (const path of ['/auth/invitations', '/users']) {
        const res = await t
          .api()
          .post(`/api/v1${path}`)
          .set(bearer(members.ORG_ADMIN.token))
          .send({ email: `g-${unique()}@example.com`, role });
        expect(res.status).toBe(403);
      }
      expect(
        await t.admin('invitations').where({ organization_id: owner.orgId }).count({ n: '*' }).first(),
      ).toEqual(before);
    },
  );

  it('FR-IAM-12 a re-invitation by ORG_ADMIN over a pending RISK_MANAGER invitation gets 403 and leaves it unchanged', async () => {
    const email = `rm-${unique()}@example.com`;
    const first = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email, role: 'RISK_MANAGER' });
    const res = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(members.ORG_ADMIN.token))
      .send({ email, role: 'AUDITOR' });
    expect(res.status).toBe(403);
    const row = await t.admin('invitations').where({ id: first.body.data.id }).first();
    expect(row.revoked_at).toBeNull();
  });

  it('FR-IAM-12 a re-invitation the actor may grant revokes the old invitation', async () => {
    const email = `re-${unique()}@example.com`;
    const first = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(members.ORG_ADMIN.token))
      .send({ email, role: 'AUDITOR' });
    const second = await t
      .api()
      .post('/api/v1/users')
      .set(bearer(members.ORG_ADMIN.token))
      .send({ email, role: 'UNDERWRITER' });
    expect(second.status).toBe(202);
    expect(
      (await t.admin('invitations').where({ id: first.body.data.id }).first()).revoked_at,
    ).not.toBeNull();
    const old = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(first), fullName: 'X Example', password: PASSWORD });
    expect(old.status).toBe(404);
  });

  it('FR-IAM-12 ORG_ADMIN cannot change the role of, or deactivate, an owner, an admin or a risk manager', async () => {
    const other = await addMember(t.api(), owner.token, 'ORG_ADMIN');
    for (const target of [owner.session.user.id, other.userId, members.RISK_MANAGER.userId]) {
      const v = await memberVersion(target);
      const role = await t
        .api()
        .patch(`/api/v1/users/${target}/role`)
        .set(bearer(members.ORG_ADMIN.token))
        .set('If-Match', `"${v}"`)
        .send({ role: 'AUDITOR' });
      const deact = await t
        .api()
        .post(`/api/v1/users/${target}/deactivate`)
        .set(bearer(members.ORG_ADMIN.token))
        .set('If-Match', `"${v}"`);
      expect([role.status, deact.status]).toEqual([403, 403]);
      expect(await memberVersion(target)).toBe(v);
    }
  });

  it('FR-IAM-12 self role change and self-deactivation get 422', async () => {
    const me = members.ORG_ADMIN.userId;
    const v = await memberVersion(me);
    expect(
      (
        await t
          .api()
          .patch(`/api/v1/users/${me}/role`)
          .set(bearer(members.ORG_ADMIN.token))
          .set('If-Match', `"${v}"`)
          .send({ role: 'AUDITOR' })
      ).status,
    ).toBe(422);
    expect(
      (
        await t
          .api()
          .post(`/api/v1/users/${me}/deactivate`)
          .set(bearer(members.ORG_ADMIN.token))
          .set('If-Match', `"${v}"`)
      ).status,
    ).toBe(422);
  });

  it('FR-IAM-11 a role change bumps role_version and the old token gets 401 TOKEN_EXPIRED', async () => {
    const m = await addMember(t.api(), owner.token, 'CREDIT_ANALYST');
    const v = await memberVersion(m.userId);
    const res = await t
      .api()
      .patch(`/api/v1/users/${m.userId}/role`)
      .set(bearer(owner.token))
      .set('If-Match', `"${v}"`)
      .send({ role: 'AUDITOR' });
    expect(res.body.data.role).toBe('AUDITOR');
    const stale = await t.api().get('/api/v1/borrowers').set(bearer(m.token));
    expect(stale.body.error.code).toBe('TOKEN_EXPIRED');
    const fresh = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${m.cookie}`)
      .set('X-CSRF', '1');
    expect(fresh.body.data.role).toBe('AUDITOR');
    expect(
      (await t.api().post('/api/v1/borrowers').set(bearer(fresh.body.data.accessToken)).send({})).status,
    ).toBe(403);
  });

  it('FR-ORG-05 an owner can demote another owner, but the remaining owner can never be removed', async () => {
    const o = await registerOrg(t.api());
    const second = await addMember(t.api(), o.token, 'ORG_OWNER');
    const v = await (async () =>
      (await t.api().get('/api/v1/users').set(bearer(second.token))).body.data.find(
        (/** @type {any} */ m) => m.userId === o.session.user.id,
      ).version)();
    const demote = await t
      .api()
      .patch(`/api/v1/users/${o.session.user.id}/role`)
      .set(bearer(second.token))
      .set('If-Match', `"${v}"`)
      .send({ role: 'AUDITOR' });
    expect(demote.status).toBe(200);
    // The sole remaining owner can only be targeted by itself (422) or by a non-owner (403 by the grant table).
    const self = await t
      .api()
      .post(`/api/v1/users/${second.userId}/deactivate`)
      .set(bearer(second.token))
      .set('If-Match', '"1"');
    expect(self.status).toBe(422);
    const owners = await t
      .admin('memberships as m')
      .join('roles as r', 'r.id', 'm.role_id')
      .where({ 'm.organization_id': o.orgId, 'r.name': 'ORG_OWNER', 'm.status': 'ACTIVE' });
    expect(owners).toHaveLength(1);
  });
});

describe('FR-IAM-05 invitation acceptance', () => {
  it('FR-IAM-05 an existing user accepts with the right password and the hash is untouched', async () => {
    const other = await registerOrg(t.api());
    const before = (await t.admin('users').where({ email: other.email }).first()).password_hash;
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email: other.email, role: 'AUDITOR' });
    const res = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(inv), password: PASSWORD, fullName: 'Ignored Name' });
    expect(res.status).toBe(201);
    expect(res.body.data.organization.id).toBe(owner.orgId);
    expect((await t.admin('users').where({ email: other.email }).first()).password_hash).toBe(before);
    const again = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email: other.email, role: 'AUDITOR' });
    expect(again.status).toBe(409);
  });

  it('FR-IAM-05 a wrong password gets 401, counts toward lockout and leaves the invitation unused', async () => {
    const other = await registerOrg(t.api());
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email: other.email, role: 'AUDITOR' });
    const res = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(inv), password: 'not-the-password-1' });
    expect(res.status).toBe(401);
    expect((await t.admin('users').where({ email: other.email }).first()).failed_login_count).toBe(1);
    expect((await t.admin('invitations').where({ id: inv.body.data.id }).first()).accepted_at).toBeNull();
  });

  it('FR-IAM-05 an unknown token gets 404 and a new user without fullName gets 400', async () => {
    expect(
      (
        await t
          .api()
          .post('/api/v1/auth/invitations/accept')
          .send({ token: 'x'.repeat(43), password: PASSWORD })
      ).status,
    ).toBe(404);
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email: `n-${unique()}@example.com`, role: 'AUDITOR' });
    expect(
      (
        await t
          .api()
          .post('/api/v1/auth/invitations/accept')
          .send({ token: inviteToken(inv), password: PASSWORD })
      ).status,
    ).toBe(400);
  });

  it('FR-IAM-05 a user with two organizations must name one at login (OD-13)', async () => {
    const other = await registerOrg(t.api());
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(owner.token))
      .send({ email: other.email, role: 'AUDITOR' });
    await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(inv), password: PASSWORD });
    const ambiguous = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: other.email, password: PASSWORD });
    expect(ambiguous.status).toBe(422);
    const chosen = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: other.email, password: PASSWORD, organizationSlug: owner.slug });
    expect(chosen.body.data.role).toBe('AUDITOR');
    expect(refreshCookie(chosen)).toBeTruthy();
  });
});
