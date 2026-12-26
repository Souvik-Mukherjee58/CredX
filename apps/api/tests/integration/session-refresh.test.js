// FR-IAM-03 refresh under concurrency (SDE-3 hardening, task 2): two tabs of one browser that refresh together both stay
// signed in, through a short grace window bound to the same client; a reuse after the window, beyond the reissue cap
// or from another client still revokes the family; logout that races a refresh leaves no live token in the family;
// refresh has its own rate limit, so many users behind one IP can refresh while the login limit stays strict.
import { createTestApp, registerOrg, refreshCookie, unique } from '../helpers/harness.js';
import { GRACE_MS, MAX_GRACE_REISSUES } from '../../src/modules/identity/sessions.js';

/** Mutable clock so a test can move time forward. */
let offsetMs = 0;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;

beforeAll(async () => {
  t = await createTestApp({ TRUST_PROXY_HOPS: '1' }, { now: () => new Date(Date.now() + offsetMs) });
});
afterEach(() => {
  offsetMs = 0;
});
afterAll(() => t.close());

const CLIENT = { ip: '10.20.30.40', ua: 'CredX-Test-Browser/1.0' };

/** A refresh from one browser (IP and user agent). @param {string | undefined} cookie @param {{ ip: string, ua: string }} [client] */
const refresh = (cookie, client = CLIENT) =>
  t
    .api()
    .post('/api/v1/auth/refresh')
    .set('X-CSRF', '1')
    .set('X-Forwarded-For', client.ip)
    .set('User-Agent', client.ua)
    .set('Cookie', `credx_refresh=${cookie}`);

/** A signed-in browser: a registered owner whose session came from CLIENT. */
async function signedIn() {
  const o = await registerOrg(t.api());
  // Move the session onto CLIENT so the family's tokens carry its IP and user agent.
  const first = await refresh(o.cookie);
  expect(first.status).toBe(200);
  return { ...o, cookie: /** @type {string} */ (refreshCookie(first)), token: first.body.data.accessToken };
}

/** Live (unrevoked, unexpired) tokens of a session family. @param {string} cookie */
async function familyOf(cookie) {
  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256').update(cookie).digest();
  const row = await t.stores.db('refresh_tokens').where({ token_hash: hash }).first('family_id');
  return t.stores.db('refresh_tokens').where({ family_id: row.family_id });
}

describe('FR-IAM-03 two tabs refreshing together', () => {
  it('both parallel refreshes with the same cookie succeed, and each new cookie keeps working', async () => {
    const s = await signedIn();
    const [a, b] = await Promise.all([refresh(s.cookie), refresh(s.cookie)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const next = [refreshCookie(a), refreshCookie(b)];
    expect(next[0]).not.toBe(next[1]);
    for (const c of next) expect((await refresh(c)).status).toBe(200);
    const audit = await t.stores
      .db('audit_events')
      .where({ organization_id: s.orgId, action: 'refresh_token.grace_reissued' })
      .count({ n: '*' })
      .first();
    expect(audit?.n).toBe('1');
  });

  it(`a reuse after the ${GRACE_MS / 1000} s grace window revokes the whole family`, async () => {
    const s = await signedIn();
    const rotated = await refresh(s.cookie);
    expect(rotated.status).toBe(200);
    offsetMs = GRACE_MS + 1000;
    expect((await refresh(s.cookie)).status).toBe(401);
    expect((await refresh(refreshCookie(rotated))).status).toBe(401);
    expect(
      (await familyOf(s.cookie)).every((r) => r.revoked_reason === 'REUSE_DETECTED' || r.revoked_at),
    ).toBe(true);
  });

  it(`the grace window allows at most ${MAX_GRACE_REISSUES} reissues of one token; one more revokes the family`, async () => {
    const s = await signedIn();
    const statuses = [];
    for (let i = 0; i < MAX_GRACE_REISSUES + 2; i += 1) statuses.push((await refresh(s.cookie)).status);
    expect(statuses).toEqual([...Array(MAX_GRACE_REISSUES + 1).fill(200), 401]);
    expect((await familyOf(s.cookie)).filter((r) => r.revoked_at === null)).toEqual([]);
  });

  it('a reuse inside the window from another client (IP or user agent) is theft: the family is revoked', async () => {
    for (const other of [
      { ip: '10.99.99.99', ua: CLIENT.ua },
      { ip: CLIENT.ip, ua: 'Other-Agent/2.0' },
    ]) {
      const s = await signedIn();
      const rotated = await refresh(s.cookie);
      expect(rotated.status).toBe(200);
      expect((await refresh(s.cookie, other)).status).toBe(401);
      expect((await refresh(refreshCookie(rotated))).status).toBe(401);
    }
  });
});

describe('FR-IAM-06 logout during refresh', () => {
  it('a logout racing a refresh leaves no token of the family able to refresh, in either order', async () => {
    for (let round = 0; round < 5; round += 1) {
      const s = await signedIn();
      const [out, ref] = await Promise.all([
        t
          .api()
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${s.token}`)
          .set('X-CSRF', '1')
          .set('Cookie', `credx_refresh=${s.cookie}`),
        refresh(s.cookie),
      ]);
      expect(out.status).toBe(204);
      expect([200, 401]).toContain(ref.status);
      const issued = refreshCookie(ref);
      if (issued) expect((await refresh(issued)).status).toBe(401);
      expect((await familyOf(s.cookie)).filter((r) => r.revoked_at === null)).toEqual([]);
    }
  });
});

// A pinned clock keeps every request in one one-minute rate-limit window; it is the middle of the current minute, so the
// tokens issued just before are still valid.
const FIXED = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 30_000);

describe('FR-IAM-04 refresh has its own rate limit', () => {
  it('many users behind one IP all refresh, while the 11th login from that IP is still 429', async () => {
    const users = await Promise.all(Array.from({ length: 25 }, () => registerOrg(t.api())));
    const strict = await createTestApp(
      { AUTH_RATE_LIMIT_PER_MINUTE: '10', TRUST_PROXY_HOPS: '1' },
      { now: () => FIXED },
    );
    try {
      const ip = `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const statuses = [];
      for (const u of users)
        statuses.push(
          (
            await strict
              .api()
              .post('/api/v1/auth/refresh')
              .set('X-CSRF', '1')
              .set('X-Forwarded-For', ip)
              .set('Cookie', `credx_refresh=${u.cookie}`)
          ).status,
        );
      expect(statuses).toEqual(Array(users.length).fill(200));
      const logins = [];
      for (let i = 0; i < 11; i += 1)
        logins.push(
          (
            await strict
              .api()
              .post('/api/v1/auth/login')
              .set('X-Forwarded-For', ip)
              .send({ email: `nobody-${unique()}@example.com`, password: 'x' })
          ).status,
        );
      expect(logins).toEqual([...Array(10).fill(401), 429]);
    } finally {
      await strict.close();
    }
  });

  it('refresh is limited per IP by its own budget', async () => {
    const strict = await createTestApp(
      { REFRESH_RATE_LIMIT_PER_MINUTE: '3', TRUST_PROXY_HOPS: '1' },
      { now: () => FIXED },
    );
    try {
      const ip = `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const statuses = [];
      for (let i = 0; i < 4; i += 1)
        statuses.push(
          (
            await strict
              .api()
              .post('/api/v1/auth/refresh')
              .set('X-CSRF', '1')
              .set('X-Forwarded-For', ip)
              .set('Cookie', 'credx_refresh=unknown-token')
          ).status,
        );
      expect(statuses).toEqual([401, 401, 401, 429]);
    } finally {
      await strict.close();
    }
  });
});
