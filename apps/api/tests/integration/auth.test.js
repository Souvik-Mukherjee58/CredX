import { createTestApp, registerOrg, bearer, refreshCookie, unique, PASSWORD } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('registration and login', () => {
  it('FR-IAM-01 registers an organization, owner and session in one transaction', async () => {
    const org = await registerOrg(t.api());
    expect(org.session.role).toBe('ORG_OWNER');
    expect(org.session.permissions).toContain('pii:read');
    expect(org.cookie).toBeTruthy();
    const head = await t.stores.db('audit_chain_heads').where({ organization_id: org.orgId }).first();
    expect(Number(head.last_seq)).toBeGreaterThanOrEqual(1);
  });

  it('FR-IAM-01 returns 409 DUPLICATE for a taken email or slug', async () => {
    const org = await registerOrg(t.api());
    const res = await t
      .api()
      .post('/api/v1/auth/register-organization')
      .send({
        organization: { name: 'X', slug: `other-${unique()}` },
        owner: { fullName: 'X Example', email: org.email, password: PASSWORD },
      });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
    const slugRes = await t
      .api()
      .post('/api/v1/auth/register-organization')
      .send({
        organization: { name: 'X', slug: org.slug },
        owner: { fullName: 'X Example', email: `n-${unique()}@example.com`, password: PASSWORD },
      });
    expect(slugRes.body.error.code).toBe('DUPLICATE');
  });

  it('NFR-SEC-03 rejects a breached or short password with 400', async () => {
    const res = await t
      .api()
      .post('/api/v1/auth/register-organization')
      .send({
        organization: { name: 'X', slug: `p-${unique()}` },
        owner: { fullName: 'X Example', email: `p-${unique()}@example.com`, password: 'password1234' },
      });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('owner.password');
  });

  it('NFR-SEC-03 stores only a bcrypt hash and SHA-256 token hashes', async () => {
    const org = await registerOrg(t.api());
    const user = await t.stores.db('users').where({ email: org.email }).first();
    expect(user.password_hash).toMatch(/^\$2b\$/);
    const tokens = await t.stores.db('refresh_tokens').where({ user_id: user.id });
    expect(tokens[0].token_hash.length).toBe(32);
    expect(tokens[0].token_hash.toString('base64url')).not.toBe(org.cookie);
  });

  it('FR-IAM-02 logs in and FR-IAM-04 returns the same 401 for unknown email and wrong password', async () => {
    const org = await registerOrg(t.api());
    const ok = await t.api().post('/api/v1/auth/login').send({ email: org.email, password: PASSWORD });
    expect(ok.status).toBe(200);
    const wrong = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: org.email, password: 'wrong-password-123' });
    const unknown = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: `nobody-${unique()}@example.com`, password: 'wrong-password-123' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('FR-IAM-04 locks the account after 5 failures in 15 minutes, even for the right password', async () => {
    const org = await registerOrg(t.api());
    for (let i = 0; i < 5; i += 1)
      await t.api().post('/api/v1/auth/login').send({ email: org.email, password: 'wrong-password-123' });
    const res = await t.api().post('/api/v1/auth/login').send({ email: org.email, password: PASSWORD });
    expect(res.status).toBe(401);
    const events = await t.stores
      .db('audit_events')
      .where({ organization_id: org.orgId, action: 'user.locked' });
    expect(events).toHaveLength(1);
  });

  it('FR-IAM-11 rejects an unknown organization field with 400 (tenant comes only from the token)', async () => {
    const org = await registerOrg(t.api());
    const res = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set(bearer(org.token))
      .set('If-Match', '"1"')
      .send({ organizationId: org.orgId });
    expect(res.status).toBe(400);
  });
});

describe('refresh rotation and logout', () => {
  // A reuse by the same client inside the grace window is two tabs refreshing together (session-refresh.test.js); a reuse
  // from another client, or after the window, is theft and revokes the family.
  it('FR-IAM-03 rotates the refresh token and revokes the family on reuse by another client', async () => {
    const org = await registerOrg(t.api());
    const first = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${org.cookie}`)
      .set('X-CSRF', '1');
    expect(first.status).toBe(200);
    const next = refreshCookie(first);
    const reuse = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${org.cookie}`)
      .set('User-Agent', 'Stolen-Token-Replay/1.0')
      .set('X-CSRF', '1');
    expect(reuse.status).toBe(401);
    const afterReuse = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${next}`)
      .set('X-CSRF', '1');
    expect(afterReuse.status).toBe(401);
  });

  it('FR-IAM-02 refresh without X-CSRF returns 403', async () => {
    const org = await registerOrg(t.api());
    const res = await t.api().post('/api/v1/auth/refresh').set('Cookie', `credx_refresh=${org.cookie}`);
    expect(res.status).toBe(403);
  });

  it('FR-IAM-06 logout revokes the session and logout-all revokes every session', async () => {
    const org = await registerOrg(t.api());
    const out = await t
      .api()
      .post('/api/v1/auth/logout')
      .set(bearer(org.token))
      .set('Cookie', `credx_refresh=${org.cookie}`)
      .set('X-CSRF', '1');
    expect(out.status).toBe(204);
    const again = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${org.cookie}`)
      .set('X-CSRF', '1');
    expect(again.status).toBe(401);
    const login = await t.api().post('/api/v1/auth/login').send({ email: org.email, password: PASSWORD });
    const all = await t.api().post('/api/v1/auth/logout-all').set(bearer(login.body.data.accessToken));
    expect(all.status).toBe(204);
    const r = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${refreshCookie(login)}`)
      .set('X-CSRF', '1');
    expect(r.status).toBe(401);
  });

  it('FR-IAM-02 rejects a missing or forged bearer token with 401', async () => {
    expect((await t.api().get('/api/v1/organizations/current')).status).toBe(401);
    expect((await t.api().get('/api/v1/organizations/current').set(bearer('x.y.z'))).status).toBe(401);
  });
});
