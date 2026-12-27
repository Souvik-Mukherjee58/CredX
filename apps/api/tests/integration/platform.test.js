import { createTestApp, registerOrg, bearer, seedLending, addMember } from '../helpers/harness.js';
import { createTokenService } from '../../src/platform/tokens.js';
import { createHealthRoutes } from '../../src/http/health.js';
import express from 'express';
import request from 'supertest';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('NFR-SEC-06 CORS and pipeline', () => {
  it('NFR-SEC-06 answers preflight only for allowed origins', async () => {
    const ok = await t.api().options('/api/v1/auth/login').set('Origin', 'http://localhost:5173');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const bad = await t.api().options('/api/v1/auth/login').set('Origin', 'https://evil.example.com');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const plain = await t.api().get('/healthz').set('Origin', 'http://localhost:5173');
    expect(plain.headers['access-control-allow-credentials']).toBe('true');
  });

  it('echoes a valid X-Request-Id and replaces an invalid one', async () => {
    const id = '0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12';
    expect((await t.api().get('/healthz').set('X-Request-Id', id)).headers['x-request-id']).toBe(id);
    expect((await t.api().get('/healthz').set('X-Request-Id', 'nope')).headers['x-request-id']).not.toBe(
      'nope',
    );
    const missing = await t.api().get('/api/v1/nowhere');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('FR-BOR-03 cursor pagination', () => {
  it('FR-BOR-03 pages with an opaque cursor and rejects a malformed one', async () => {
    const org = await registerOrg(t.api());
    await addMember(t.api(), org.token, 'AUDITOR');
    await addMember(t.api(), org.token, 'UNDERWRITER');
    const p1 = await t.api().get('/api/v1/users?limit=2&sort=createdAt').set(bearer(org.token));
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.meta.nextCursor).toBeTruthy();
    const p2 = await t
      .api()
      .get(`/api/v1/users?limit=2&sort=createdAt&cursor=${p1.body.meta.nextCursor}`)
      .set(bearer(org.token));
    expect(p2.body.data).toHaveLength(1);
    expect(p2.body.meta.nextCursor).toBeNull();
    const ids = [...p1.body.data, ...p2.body.data].map((/** @type {any} */ u) => u.userId);
    expect(new Set(ids).size).toBe(3);
    expect((await t.api().get('/api/v1/users?cursor=garbage').set(bearer(org.token))).status).toBe(400);
    const wrongSort = await t
      .api()
      .get(`/api/v1/users?limit=2&cursor=${p1.body.meta.nextCursor}`)
      .set(bearer(org.token));
    expect(wrongSort.status).toBe(400);
  });
});

describe('FR-IAM-02 token checks', () => {
  it('FR-IAM-02 an expired access token returns 401 TOKEN_EXPIRED', async () => {
    const org = await registerOrg(t.api());
    const expired = createTokenService({
      key: t.config.JWT_SIGNING_KEY,
      issuer: t.config.JWT_ISSUER,
      ttlSeconds: -10,
    }).signAccess({ userId: org.session.user.id, orgId: org.orgId, sessionId: org.orgId, roleVersion: 1 });
    const res = await t.api().get('/api/v1/organizations/current').set(bearer(expired));
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
    const otherIssuer = createTokenService({
      key: t.config.JWT_SIGNING_KEY,
      issuer: 'someone-else',
      ttlSeconds: 60,
    }).signAccess({ userId: org.session.user.id, orgId: org.orgId, sessionId: org.orgId, roleVersion: 1 });
    expect(
      (await t.api().get('/api/v1/organizations/current').set(bearer(otherIssuer))).body.error.code,
    ).toBe('UNAUTHENTICATED');
  });

  it('FR-ORG-03 a suspended organization ends its sessions, and logins return 401', async () => {
    const org = await registerOrg(t.api());
    await seedLending(t.api(), org.token);
    await t.admin('organizations').where({ id: org.orgId }).update({ status: 'SUSPENDED' });
    expect((await t.api().get('/api/v1/borrowers').set(bearer(org.token))).status).toBe(401);
    expect(
      (
        await t
          .api()
          .post('/api/v1/auth/login')
          .send({ email: org.email, password: 'correct-horse-battery-staple' })
      ).status,
    ).toBe(401);
  });
});

describe('NFR-REL readiness', () => {
  it('readiness returns 503 SERVICE_UNAVAILABLE when a dependency is down', async () => {
    const app = express();
    app.use(
      createHealthRoutes({
        db: t.stores.db,
        mongo: t.stores.mongo,
        redis: t.stores.redis,
        extraReady: { queue: () => Promise.reject(new Error('down')) },
      }),
    );
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body.error.details).toEqual([{ path: 'queue', message: 'down' }]);
  });
});
