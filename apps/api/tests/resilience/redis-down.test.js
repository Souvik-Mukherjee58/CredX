// Chaos: Redis unreachable (failure-mode analysis "Rate limits when Redis is down", ADR-0021).
// Expected behaviour, proved below:
// - public auth routes fail CLOSED: 503 SERVICE_UNAVAILABLE with Retry-After, never 500;
// - every other route fails OPEN: it still answers (permissions come from Postgres) and a warning is logged;
// - a request with an Idempotency-Key fails closed (503): its in-flight lock needs Redis;
// - /readyz reports redis down with 503.
import { createTestApp, registerOrg, bearer } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let healthy;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let broken;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;

beforeAll(async () => {
  healthy = await createTestApp();
  o = await registerOrg(healthy.api());
  // Same Postgres and Mongo, but Redis points at a port nothing listens on.
  broken = await createTestApp({ REDIS_URL: 'redis://127.0.0.1:6399/1' });
});
afterAll(async () => {
  await broken.close();
  await healthy.close();
});

describe('Redis down', () => {
  it('login and refresh fail closed with 503 and Retry-After', async () => {
    const login = await broken.api().post('/api/v1/auth/login').send({ email: o.email, password: 'x' });
    expect([login.status, login.body.error.code, login.headers['retry-after']]).toEqual([
      503,
      'SERVICE_UNAVAILABLE',
      '5',
    ]);
    const refresh = await broken.api().post('/api/v1/auth/refresh').set('X-CSRF', '1');
    expect(refresh.status).toBe(503);
    const why = broken.logs.map((l) => JSON.parse(l)).find((l) => l.msg?.startsWith('request refused'));
    expect(why).toMatchObject({
      msg: 'request refused: redis unavailable',
      err: { name: expect.any(String) },
    });
  });

  it('authenticated reads and writes still work (fail open) and a warning is logged', async () => {
    const list = await broken.api().get('/api/v1/borrowers').set(bearer(o.token));
    expect(list.status).toBe(200);
    const product = await broken
      .api()
      .post('/api/v1/calculations/emi')
      .set(bearer(o.token))
      .send({
        principal: { amountMinor: '100000', currency: 'INR' },
        annualRate: '0.120000',
        tenureMonths: 12,
      });
    expect(product.status).toBe(200);
    expect(broken.logs.some((l) => l.includes('rate limit skipped: redis unavailable'))).toBe(true);
  });

  it('an idempotent request fails closed with 503', async () => {
    const res = await broken
      .api()
      .post('/api/v1/borrowers')
      .set(bearer(o.token))
      .set('Idempotency-Key', 'redis-down-key-1')
      .send({
        type: 'INDIVIDUAL',
        fullName: 'Chaos Example',
        dateOfBirth: '1990-03-03',
        pan: 'CHAOS1234F',
        employmentType: 'SALARIED',
      });
    expect([res.status, res.body.error.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
  });

  it('no 500 on a sweep of routes, and /readyz says redis is down', async () => {
    const paths = [
      '/api/v1/organizations/current',
      '/api/v1/loan-applications',
      '/api/v1/loan-products',
      '/api/v1/users',
      '/api/v1/dashboard/summary',
    ];
    for (const p of paths) {
      const res = await broken.api().get(p).set(bearer(o.token));
      expect({ p, status: res.status }).toEqual({ p, status: 200 });
    }
    const ready = await broken.api().get('/readyz');
    expect(ready.status).toBe(503);
    expect(ready.body.error.details).toEqual([{ path: 'redis', message: 'down' }]);
  });
});
