// Session and member edges (FR-IAM-02, FR-IAM-03, FR-IAM-05, FR-IAM-06, FR-ORG-05): refresh after the membership
// ends or the token expires, logout without a cookie, rehash on login, invitation edge cases.
import {
  createTestApp,
  registerOrg,
  bearer,
  addMember,
  refreshCookie,
  PASSWORD,
  unique,
} from '../helpers/harness.js';
import { createLockout } from '../../src/modules/identity/lockout.service.js';

/** Mutable clock so a test can move time forward. */
let offsetMs = 0;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;

beforeAll(async () => {
  t = await createTestApp({}, { now: () => new Date(Date.now() + offsetMs) });
});
afterEach(() => {
  offsetMs = 0;
});
afterAll(() => t.close());

/** @param {string | undefined} cookie */
const refresh = (cookie) => {
  const req = t.api().post('/api/v1/auth/refresh').set('X-CSRF', '1');
  return cookie ? req.set('Cookie', `credx_refresh=${cookie}`) : req;
};

describe('FR-IAM-03 refresh edges', () => {
  it('no cookie and an unknown cookie are both 401', async () => {
    expect((await refresh(undefined)).status).toBe(401);
    expect((await refresh('not-a-real-token')).status).toBe(401);
  });

  it('a refresh token stops working after its 7-day lifetime', async () => {
    const o = await registerOrg(t.api());
    offsetMs = 8 * 24 * 3600 * 1000;
    expect((await refresh(o.cookie)).status).toBe(401);
  });

  it('a deactivated member cannot refresh in that organization', async () => {
    const o = await registerOrg(t.api());
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    const list = await t.api().get('/api/v1/users').set(bearer(o.token));
    const v = list.body.data.find((/** @type {{ userId: string }} */ x) => x.userId === m.userId).version;
    const deact = await t
      .api()
      .post(`/api/v1/users/${m.userId}/deactivate`)
      .set(bearer(o.token))
      .set('If-Match', `"${v}"`);
    expect(deact.status).toBe(200);
    expect((await refresh(m.cookie)).status).toBe(401);
    // Deactivating again is an invalid transition, not a silent success.
    const again = await t
      .api()
      .post(`/api/v1/users/${m.userId}/deactivate`)
      .set(bearer(o.token))
      .set('If-Match', `"${v + 1}"`);
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
  });
});

describe('FR-IAM-06 logout edges', () => {
  it('logout without a refresh cookie still succeeds and is audited', async () => {
    const o = await registerOrg(t.api());
    const res = await t.api().post('/api/v1/auth/logout').set(bearer(o.token)).set('X-CSRF', '1');
    expect(res.status).toBe(204);
    const actions = await t.stores.db('audit_events').where({ organization_id: o.orgId }).pluck('action');
    expect(actions).toContain('user.logged_out');
  });
});

describe('FR-IAM-04 lockout under concurrency', () => {
  it('QR1-F-02 eight parallel wrong passwords lock the account; the right password then gets 401', async () => {
    const o = await registerOrg(t.api());
    const wrong = () =>
      t.api().post('/api/v1/auth/login').send({ email: o.email, password: 'wrong-password-123' });
    const results = await Promise.all(Array.from({ length: 8 }, wrong));
    expect(results.every((r) => r.status === 401)).toBe(true);
    const user = await t.stores.db('users').where({ email: o.email }).first();
    expect(user.failed_login_count).toBeGreaterThanOrEqual(5);
    expect(user.locked_until).not.toBeNull();
    const right = await t.api().post('/api/v1/auth/login').send({ email: o.email, password: PASSWORD });
    expect(right.status).toBe(401);
  });
});

describe('FR-IAM-04 attempt reservation', () => {
  it('QR2-F-01 eight parallel reservations allow exactly five password checks and refuse three', async () => {
    const o = await registerOrg(t.api());
    const user = await t.stores.db('users').where({ email: o.email }).first();
    const lockout = createLockout({ db: t.stores.db, clock: t.clock });
    const results = await Promise.all(Array.from({ length: 8 }, () => lockout.reserveAttempt(user.id)));
    expect(results.filter((r) => !r.blocked)).toHaveLength(5);
    expect(results.filter((r) => r.blocked)).toHaveLength(3);
    expect(results.filter((r) => r.lockedNow)).toHaveLength(1);
  });

  it('QR2-F-01 a correct password sent right behind a burst of wrong ones cannot reset the lock', async () => {
    const o = await registerOrg(t.api());
    const wrong = Array.from({ length: 8 }, () =>
      t.api().post('/api/v1/auth/login').send({ email: o.email, password: 'wrong-password-123' }),
    );
    const burst = Promise.all(wrong);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const right = await t.api().post('/api/v1/auth/login').send({ email: o.email, password: PASSWORD });
    await burst;
    const user = await t.stores.db('users').where({ email: o.email }).first();
    // Either the right password was among the first five checks (and released only its own reservation), or it
    // was refused; in both cases the account ends locked and no more than five passwords were checked.
    expect(user.locked_until).not.toBeNull();
    expect(user.failed_login_count).toBeGreaterThanOrEqual(5);
    if (right.status === 200) expect(user.failed_login_count).toBe(8);
  });

  it('QR2-F-01 a correct password releases its reservation (the count goes back)', async () => {
    const o = await registerOrg(t.api());
    await t.api().post('/api/v1/auth/login').send({ email: o.email, password: 'wrong-password-123' });
    await t.api().post('/api/v1/auth/login').send({ email: o.email, password: PASSWORD });
    const user = await t.stores.db('users').where({ email: o.email }).first();
    expect([user.failed_login_count, user.locked_until]).toEqual([0, null]);
  });
});

describe('FR-IAM-02 login edges', () => {
  it('NFR-SEC-03 rehashes a password stored with a lower cost on the next login', async () => {
    const o = await registerOrg(t.api());
    const before = await t.stores.db('users').where({ email: o.email }).first('password_hash');
    expect(before.password_hash.startsWith('$2b$04$')).toBe(true);
    const stronger = await createTestApp({ PASSWORD_HASH_COST: '5' });
    try {
      const login = await stronger
        .api()
        .post('/api/v1/auth/login')
        .send({ email: o.email, password: PASSWORD });
      expect(login.status).toBe(200);
    } finally {
      await stronger.close();
    }
    const after = await t.stores.db('users').where({ email: o.email }).first('password_hash');
    expect(after.password_hash.startsWith('$2b$05$')).toBe(true);
  });
});

describe('FR-IAM-05 invitation edges', () => {
  it('a new account needs fullName and a policy-compliant password', async () => {
    const o = await registerOrg(t.api());
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(o.token))
      .send({ email: `new-${unique()}@example.com`, role: 'AUDITOR' });
    const token = inv.body.data.acceptUrl.split('#token=')[1];
    const noName = await t.api().post('/api/v1/auth/invitations/accept').send({ token, password: PASSWORD });
    expect([noName.status, noName.body.error.details[0].path]).toEqual([400, 'fullName']);
    const weak = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token, password: 'short', fullName: 'New Example' });
    expect(weak.status).toBe(400);
    const ok = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token, password: PASSWORD, fullName: 'New Example' });
    expect([ok.status, refreshCookie(ok) !== undefined]).toEqual([201, true]);
    const reused = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token, password: PASSWORD, fullName: 'New Example' });
    expect(reused.status).toBe(404);
  });

  it('an expired invitation is 404', async () => {
    const o = await registerOrg(t.api());
    const inv = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(o.token))
      .send({ email: `late-${unique()}@example.com`, role: 'AUDITOR' });
    const token = inv.body.data.acceptUrl.split('#token=')[1];
    offsetMs = 73 * 3600 * 1000;
    const res = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token, password: PASSWORD, fullName: 'Late Example' });
    expect(res.status).toBe(404);
  });

  it('inviting an existing member of this organization is 409', async () => {
    const o = await registerOrg(t.api());
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    const res = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(o.token))
      .send({ email: m.email, role: 'AUDITOR' });
    expect([res.status, res.body.error.code]).toEqual([409, 'CONFLICT']);
  });
});
