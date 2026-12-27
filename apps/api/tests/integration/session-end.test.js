// A session that has ended opens nothing more (FR-IAM-03, FR-IAM-06, FR-IAM-11, FR-ORG-03): its access token gets 401 on
// the very next request, whichever way it ended, while every other session goes on.
import jwt from 'jsonwebtoken';
import {
  addMember,
  bearer,
  createTestApp,
  inviteToken,
  PASSWORD,
  refreshCookie,
  registerOrg,
} from '../helpers/harness.js';

const NEW_PASSWORD = 'another-long-secret-phrase';
const ENDED = [401, 'TOKEN_EXPIRED'];

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** @typedef {{ token: string, cookie?: string }} Session */

/** What a request with this session's access token gets. @param {Session} s */
async function reads(s) {
  const res = await t.api().get('/api/v1/organizations/current').set(bearer(s.token));
  return res.status === 200 ? [200] : [res.status, res.body.error.code];
}

/** @param {Session} s @param {string} path @param {object} [body] */
const post = (s, path, body = {}) =>
  t
    .api()
    .post(`/api/v1${path}`)
    .set(bearer(s.token))
    .set({ 'X-CSRF': '1', Cookie: s.cookie ? `credx_refresh=${s.cookie}` : '' })
    .send(body);

/** @param {import('supertest').Response} res @returns {Session} */
const sessionOf = (res) => ({ token: res.body.data.accessToken, cookie: refreshCookie(res) });

/** @param {string} email @param {string} [organizationSlug] */
const login = async (email, organizationSlug) =>
  sessionOf(
    await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, organizationSlug })
      .expect(200),
  );

/** @param {string | undefined} cookie */
const refresh = (cookie) =>
  t
    .api()
    .post('/api/v1/auth/refresh')
    .set({ 'X-CSRF': '1', Cookie: `credx_refresh=${cookie}` });

/** @param {Session} s @param {string} [currentPassword] */
const changePassword = (s, currentPassword = PASSWORD) =>
  post(s, '/auth/password', { currentPassword, newPassword: NEW_PASSWORD });

/** @param {Session} owner @param {string} userId */
async function deactivate(owner, userId) {
  const members = await t.api().get('/api/v1/users').set(bearer(owner.token));
  const { version } = members.body.data.find((/** @type {{ userId: string }} */ m) => m.userId === userId);
  return post(owner, `/users/${userId}/deactivate`).set('If-Match', `"${version}"`);
}

/** The owner of `a` joins organization `b` and gets a session there. @param {{ email: string }} a @param {Session} b */
async function join(a, b) {
  const invited = await post(b, '/auth/invitations', { email: a.email, role: 'AUDITOR' }).expect(201);
  const body = { token: inviteToken(invited), password: PASSWORD };
  return sessionOf(await t.api().post('/api/v1/auth/invitations/accept').send(body).expect(201));
}

describe('an ended session gets 401 on its next request', () => {
  it('after a password change: every other one, in every organization; the one in use goes on', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const [other, elsewhere] = [await login(a.email), await join(a, b)];
    expect([await reads(other), await reads(elsewhere)]).toEqual([[200], [200]]);

    expect((await changePassword(a)).status).toBe(204);

    expect([await reads(other), await reads(elsewhere)]).toEqual([ENDED, ENDED]);
    expect(await reads(a)).toEqual([200]);
    expect(await reads(b)).toEqual([200]);
  });

  it('after a password change made without the refresh cookie the session in use goes on too', async () => {
    const a = await registerOrg(t.api());
    const other = await login(a.email);
    expect((await changePassword({ token: a.token })).status).toBe(204);
    expect([await reads(a), await reads(other)]).toEqual([[200], ENDED]);
    expect((await refresh(a.cookie)).status).toBe(200);
  });

  it('after logout, also for the access tokens of earlier refreshes; another device goes on', async () => {
    const a = await registerOrg(t.api());
    const other = await login(a.email);
    const later = sessionOf(await refresh(a.cookie).expect(200));
    expect((await post(later, '/auth/logout')).status).toBe(204);
    expect([await reads(later), await reads(a), await reads(other)]).toEqual([ENDED, ENDED, [200]]);
  });

  it('after logout with the cookie of a session in another organization: both, and no other', async () => {
    const [a, b] = [await registerOrg(t.api()), await registerOrg(t.api())];
    const there = await join(a, b);
    const other = await login(a.email, a.slug);
    expect((await post({ token: a.token, cookie: there.cookie }, '/auth/logout')).status).toBe(204);
    expect([await reads(a), await reads(there), await reads(other)]).toEqual([ENDED, ENDED, [200]]);
    expect((await refresh(there.cookie)).status).toBe(401);
    const events = await t
      .admin('audit_events')
      .where({ organization_id: b.orgId, action: 'user.logged_out' });
    expect(events).toHaveLength(1);
  });

  it('after logout with the cookie of another person: only the session of the token', async () => {
    const [a, b] = [await registerOrg(t.api()), await registerOrg(t.api())];
    expect((await post({ token: a.token, cookie: b.cookie }, '/auth/logout')).status).toBe(204);
    expect([await reads(a), await reads(b)]).toEqual([ENDED, [200]]);
  });

  it('after logout without the refresh cookie: the token names its session', async () => {
    const a = await registerOrg(t.api());
    expect((await post({ token: a.token }, '/auth/logout')).status).toBe(204);
    expect(await reads(a)).toEqual(ENDED);
    expect((await refresh(a.cookie)).status).toBe(401);
  });

  it('after logout-all: every one of the user, in every organization; other users go on', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const colleague = await addMember(t.api(), a.token, 'AUDITOR');
    const [other, elsewhere] = [await login(a.email), await join(a, b)];
    expect((await post(a, '/auth/logout-all')).status).toBe(204);
    expect([await reads(a), await reads(other), await reads(elsewhere)]).toEqual([ENDED, ENDED, ENDED]);
    expect([await reads(colleague), await reads(b)]).toEqual([[200], [200]]);
  });

  it('after a refresh token is used again: the whole session of that token, no other', async () => {
    const a = await registerOrg(t.api());
    const other = await login(a.email);
    const next = sessionOf(await refresh(a.cookie).expect(200));
    // Another client presents the token that was already used.
    expect((await refresh(a.cookie).set('User-Agent', 'thief')).status).toBe(401);
    expect([await reads(a), await reads(next), await reads(other)]).toEqual([ENDED, ENDED, [200]]);
  });

  it('after deactivation: in that organization only', async () => {
    const [o, elsewhere] = [await registerOrg(t.api()), await registerOrg(t.api())];
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    const colleague = await addMember(t.api(), o.token, 'AUDITOR');
    const there = await join(m, elsewhere);
    expect((await deactivate(o, m.userId)).status).toBe(200);
    expect([await reads(m), await reads(there), await reads(colleague)]).toEqual([ENDED, [200], [200]]);
  });

  it('and a session from before a deactivation stays ended after the reactivation', async () => {
    const o = await registerOrg(t.api());
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    const { body } = await deactivate(o, m.userId);
    await post(o, `/users/${m.userId}/reactivate`).set('If-Match', `"${body.data.version}"`).expect(200);
    expect(await reads(m)).toEqual(ENDED);
    expect(await reads(await login(m.email))).toEqual([200]);
  });

  it('after the organization is suspended; other organizations of the same person go on', async () => {
    const [a, b] = [await registerOrg(t.api()), await registerOrg(t.api())];
    const elsewhere = await join(a, b);
    await t.admin('organizations').where({ id: a.orgId }).update({ status: 'SUSPENDED' });
    expect([await reads(a), await reads(elsewhere)]).toEqual([ENDED, [200]]);
    expect((await refresh(a.cookie)).status).toBe(401);
  });

  it('after the longest life of a session, 30 days, even inside the 15 minutes of its token', async () => {
    const a = await registerOrg(t.api());
    const past = new Date(Date.now() - 1000);
    await t
      .admin('refresh_tokens')
      .where({ organization_id: a.orgId })
      .update({ expires_at: past, family_expires_at: past });
    expect(await reads(a)).toEqual(ENDED);
  });
});

describe('the session claim of an access token', () => {
  const sign = (/** @type {object} */ claims) =>
    jwt.sign(claims, Buffer.from(t.config.JWT_SIGNING_KEY, 'base64'), {
      issuer: t.config.JWT_ISSUER,
      expiresIn: 900,
    });

  it('a token of an earlier release has none: it is expired, and a refresh gives one that works', async () => {
    const a = await registerOrg(t.api());
    const old = { token: sign({ sub: a.session.user.id, org: a.orgId, rv: 1 }) };
    expect(await reads(old)).toEqual(ENDED);
    const next = sessionOf(await refresh(a.cookie).expect(200));
    expect(await reads(next)).toEqual([200]);
  });

  it('the access read of the earlier release still answers, for its processes during a rollout', async () => {
    const a = await registerOrg(t.api());
    const { rows } = await t.stores.db.raw('SELECT * FROM credx_session_access(?, ?)', [
      a.orgId,
      a.session.user.id,
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        status: 'ACTIVE',
        org_status: 'ACTIVE',
        role_version: 1,
        role_name: 'ORG_OWNER',
      }),
    ]);
  });

  it('must be the live session of this user in this organization, and no other', async () => {
    const [a, b] = [await registerOrg(t.api()), await registerOrg(t.api())];
    const m = await addMember(t.api(), a.token, 'AUDITOR');
    const sidOf = (/** @type {string} */ token) => /** @type {{ sid: string }} */ (jwt.decode(token)).sid;
    const as = (/** @type {string} */ sid) => ({
      token: sign({ sub: a.session.user.id, org: a.orgId, rv: 1, sid }),
    });
    expect(await reads(as(sidOf(a.token)))).toEqual([200]);
    expect([await reads(as(sidOf(m.token))), await reads(as(sidOf(b.token)))]).toEqual([ENDED, ENDED]);
    expect((await reads(as('not-a-uuid')))[0]).toBe(401);
  });
});

describe('a request at the same moment as the end of its session', () => {
  it('is answered in full or refused, and every request after the end is refused', async () => {
    for (let round = 0; round < 5; round += 1) {
      const a = await registerOrg(t.api());
      const other = await login(a.email);
      const write = () =>
        post(other, '/borrowers', {
          type: 'INDIVIDUAL',
          fullName: `Round ${round}`,
          dateOfBirth: '1990-01-01',
          employmentType: 'SALARIED',
          declaredMonthlyIncome: { amountMinor: '7500000', currency: 'INR' },
          pan: 'ABCDE1234F',
        });
      const [ended, raced] = await Promise.all([changePassword(a), write()]);
      expect(ended.status).toBe(204);
      const saved = await t.admin('borrowers').where({ organization_id: a.orgId });
      expect([raced.status, saved.length]).toEqual(raced.status === 201 ? [201, 1] : [401, 0]);
      expect(await reads(other)).toEqual(ENDED);
    }
  });

  it('a refresh that races a password change leaves no access token that works', async () => {
    for (let round = 0; round < 5; round += 1) {
      const a = await registerOrg(t.api());
      const other = await login(a.email);
      const [changed, raced] = await Promise.all([changePassword(a), refresh(other.cookie)]);
      expect(changed.status).toBe(204);
      if (raced.status === 200) expect(await reads(sessionOf(raced))).toEqual(ENDED);
    }
  });

  it('two sessions that change the password at once: one succeeds and only it goes on', async () => {
    const a = await registerOrg(t.api());
    const b = await login(a.email);
    const results = await Promise.all([changePassword(a), changePassword(b)]);
    const won = results.map((r) => r.status === 204);
    expect(won.filter(Boolean)).toHaveLength(1);
    expect([await reads(a), await reads(b)]).toEqual(won.map((w) => (w ? [200] : ENDED)));
  });
});
