// A signed-in user changes their password (FR-IAM-06, NFR-SEC-03): the current one is checked with the login lockout,
// every other session ends in the same transaction and the one in use goes on, whatever runs at the same moment.
import {
  createTestApp,
  registerOrg,
  addMember,
  bearer,
  refreshCookie,
  inviteToken,
  PASSWORD,
} from '../helpers/harness.js';
import { createCredentials } from '../../src/modules/identity/credentials.service.js';

const NEW_PASSWORD = 'another-long-secret-phrase';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** @param {{ token: string, cookie?: string }} s @param {string} currentPassword @param {string} [newPassword] */
const change = (s, currentPassword, newPassword = NEW_PASSWORD) =>
  t
    .api()
    .post('/api/v1/auth/password')
    .set(bearer(s.token))
    .set('X-CSRF', '1')
    .set('Cookie', s.cookie ? `credx_refresh=${s.cookie}` : '')
    .send({ currentPassword, newPassword });

/** @param {string} email @param {string} password @param {string} [organizationSlug] */
const login = (email, password, organizationSlug) =>
  t.api().post('/api/v1/auth/login').send({ email, password, organizationSlug });

/** @param {string | undefined} cookie */
const refresh = (cookie) =>
  t.api().post('/api/v1/auth/refresh').set('X-CSRF', '1').set('Cookie', `credx_refresh=${cookie}`);

describe('POST /auth/password', () => {
  it('changes the password, keeps the session in use and refuses every other one', async () => {
    const o = await registerOrg(t.api());
    const other = refreshCookie(await login(o.email, PASSWORD));

    expect((await change(o, PASSWORD)).status).toBe(204);

    expect((await refresh(other)).status).toBe(401);
    expect((await refresh(o.cookie)).status).toBe(200);
    expect((await login(o.email, PASSWORD)).status).toBe(401);
    expect((await login(o.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('ends the sessions of the user in every other organization too', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const invited = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(b.token))
      .send({ email: a.email, role: 'AUDITOR' });
    const joined = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(invited), password: PASSWORD });
    expect(joined.status).toBe(201);

    expect((await change(a, PASSWORD)).status).toBe(204);

    expect((await refresh(refreshCookie(joined))).status).toBe(401);
    expect((await refresh(a.cookie)).status).toBe(200);
  });

  it('without its refresh cookie the session in use still goes on: the access token names it', async () => {
    const o = await registerOrg(t.api());
    const other = refreshCookie(await login(o.email, PASSWORD));
    expect((await change({ token: o.token }, PASSWORD)).status).toBe(204);
    expect((await refresh(o.cookie)).status).toBe(200);
    expect((await refresh(other)).status).toBe(401);
  });

  it("another user's refresh cookie changes nothing about which session goes on", async () => {
    const o = await registerOrg(t.api());
    const other = refreshCookie(await login(o.email, PASSWORD));
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    expect((await change({ token: o.token, cookie: m.cookie }, PASSWORD)).status).toBe(204);
    expect((await refresh(o.cookie)).status).toBe(200);
    expect((await refresh(other)).status).toBe(401);
    expect((await refresh(m.cookie)).status).toBe(200);
  });

  it('a wrong current password changes nothing and does not look like a lost session', async () => {
    const o = await registerOrg(t.api());
    const other = refreshCookie(await login(o.email, PASSWORD));
    const res = await change(o, 'not-the-password-1');
    expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    expect(res.body.error.details[0].path).toBe('currentPassword');
    expect((await refresh(other)).status).toBe(200);
    expect((await login(o.email, PASSWORD)).status).toBe(200);
  });

  it('five wrong passwords lock the account for this route and for login, and the answer does not tell', async () => {
    const o = await registerOrg(t.api());
    const wrong = [];
    for (let i = 0; i < 5; i += 1) wrong.push(await change(o, 'not-the-password-1'));
    const locked = await change(o, PASSWORD);
    const said = (/** @type {import('supertest').Response} */ r) => [r.status, r.body.error.message];
    expect(said(locked)).toEqual(said(wrong[0]));
    expect((await login(o.email, PASSWORD)).status).toBe(401);
  });

  it.each([
    ['too short', 'short'],
    ['the current one', PASSWORD],
    ['a common one', 'passwordpassword'],
  ])('refuses a new password that is %s', async (_name, newPassword) => {
    const o = await registerOrg(t.api());
    const res = await change(o, PASSWORD, newPassword);
    expect([res.status, res.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(res.body.error.details[0].path).toBe('newPassword');
  });

  it('refuses the email as a new password', async () => {
    const o = await registerOrg(t.api());
    expect((await change(o, PASSWORD, o.email)).status).toBe(400);
  });

  it('is audited, success and failure, without either password', async () => {
    const o = await registerOrg(t.api());
    await change(o, 'not-the-password-1');
    await change(o, PASSWORD);
    const events = await t.admin('audit_events').where({ organization_id: o.orgId });
    const actions = events.map((e) => e.action);
    expect(actions).toContain('user.password_change_failed');
    expect(actions).toContain('user.password_changed');
    const text = JSON.stringify(events) + t.logs.join('\n');
    for (const secret of [PASSWORD, NEW_PASSWORD, 'not-the-password-1']) expect(text).not.toContain(secret);
  });

  it('needs the X-CSRF header, like every route under the path of the refresh cookie that changes a session', async () => {
    const o = await registerOrg(t.api());
    const res = await t
      .api()
      .post('/api/v1/auth/password')
      .set(bearer(o.token))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe('POST /auth/password at the same moment as something else', () => {
  it('a refresh of another session that races the change never leaves a live session behind', async () => {
    for (let round = 0; round < 5; round += 1) {
      const o = await registerOrg(t.api());
      const other = refreshCookie(await login(o.email, PASSWORD));
      const [changed, raced] = await Promise.all([change(o, PASSWORD), refresh(other)]);
      expect(changed.status).toBe(204);
      expect((await refresh(refreshCookie(raced) ?? other)).status).toBe(401);
    }
  });

  it('a login with the old password that races the change never leaves a live session behind', async () => {
    for (let round = 0; round < 5; round += 1) {
      const o = await registerOrg(t.api());
      const [changed, raced] = await Promise.all([change(o, PASSWORD), login(o.email, PASSWORD)]);
      expect(changed.status).toBe(204);
      if (raced.status === 200) expect((await refresh(refreshCookie(raced))).status).toBe(401);
    }
  });

  it('a login that checked the old password before the change cannot start a session after it', async () => {
    const o = await registerOrg(t.api());
    const credentials = createCredentials({ db: t.stores.db, clock: t.clock, hashCost: 4 });
    const checked = await credentials.verifyCredentials(o.email, PASSWORD);
    const allowed = () => t.stores.db.transaction((tx) => credentials.stillValid(tx, checked, PASSWORD));
    expect(await allowed()).toBe(true);
    expect((await change(o, PASSWORD)).status).toBe(204);
    expect(await allowed()).toBe(false);
  });

  it('of two changes only one succeeds, and its password is the one that works', async () => {
    const o = await registerOrg(t.api());
    const passwords = ['first-new-long-password', 'second-new-long-password'];
    const results = await Promise.all(passwords.map((p) => change(o, PASSWORD, p)));
    expect(results.map((r) => r.status).sort()).toEqual([204, 422]);
    const statuses = await Promise.all(passwords.map(async (p) => (await login(o.email, p)).status));
    expect(statuses).toEqual(results.map((r) => (r.status === 204 ? 200 : 401)));
  });
});

describe('the rate limit of POST /auth/password', () => {
  it('has the strict budget of a login, per user', async () => {
    const now = new Date(); // stands still, so that all requests count in one minute
    const strict = await createTestApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3' }, { now: () => now });
    try {
      const o = await registerOrg(t.api());
      const send = () =>
        strict.api().post('/api/v1/auth/password').set(bearer(o.token)).set('X-CSRF', '1').send({});
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push((await send()).status);
      expect(statuses).toEqual([400, 400, 400, 429]);
    } finally {
      await strict.close();
    }
  });
});
