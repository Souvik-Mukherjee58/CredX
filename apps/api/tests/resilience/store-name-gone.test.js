// The name of a stopped container no longer resolves, so an outage is not always a refused connection (ADR-0021).
import { bearer, createTestApp, registerOrg } from '../helpers/harness.js';

it('PostgreSQL whose name is gone: 503 with Retry-After', async () => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  url.hostname = 'stopped-store.invalid';
  const whole = await createTestApp();
  const t = await createTestApp({ DATABASE_URL: url.toString() });
  try {
    const o = await registerOrg(whole.api());
    const res = await t.api().get('/api/v1/borrowers').set(bearer(o.token));
    expect([res.status, res.body.error?.code, res.headers['retry-after']]).toEqual([
      503,
      'SERVICE_UNAVAILABLE',
      '5',
    ]);
  } finally {
    await t.close();
    await whole.close();
  }
});
