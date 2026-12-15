// NFR-SEC-06 browser security (QR1-F-03): the SPA sends the headers of 11 Security architecture, the API marks
// responses no-store, and after login no token is in localStorage, sessionStorage, IndexedDB or a readable cookie.
import { test, expect } from '@playwright/test';
import { unique, PASSWORD, postPolitely } from './helpers.js';

const SPA_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
};

test('the SPA and the API send the documented security headers', async ({ request }) => {
  for (const path of ['/', '/borrowers']) {
    const res = await request.get(path);
    expect(res.status()).toBe(200);
    for (const [name, value] of Object.entries(SPA_HEADERS))
      expect(res.headers()[name], `${path} ${name}`).toBe(value);
  }
  const api = await request.post('/api/v1/auth/login', {
    data: { email: 'nobody@example.com', password: 'x' },
  });
  expect(api.headers()['cache-control']).toBe('no-store');
});

test('after login no token is stored where page scripts can read it', async ({ page, request }) => {
  test.setTimeout(150_000); // may wait out one rate-limit window (Retry-After)
  const tag = unique();
  const email = `storage-${tag}@example.com`;
  const reg = await postPolitely(request, '/api/v1/auth/register-organization', {
    data: {
      organization: { name: `Storage Lender ${tag}`, slug: `storage-${tag}` },
      owner: { fullName: 'Owner Example', email, password: PASSWORD },
    },
  });
  expect(reg.status()).toBe(201);
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  const dashboard = page.getByRole('heading', { name: 'Dashboard' });
  const limited = page.getByText('Too many requests; retry later.');
  await expect(dashboard.or(limited)).toBeVisible();
  if (await limited.isVisible()) {
    await page.waitForTimeout(61_000); // the public auth budget resets each minute (Retry-After)
    await page.getByRole('button', { name: 'Log in' }).click();
  }
  await expect(dashboard).toBeVisible();
  const stored = await page.evaluate(async () => ({
    local: Object.keys(localStorage).length,
    session: Object.keys(sessionStorage).length,
    idb: (await indexedDB.databases()).length,
    cookie: document.cookie,
  }));
  expect(stored).toEqual({ local: 0, session: 0, idb: 0, cookie: '' });
  const cookies = await page.context().cookies();
  const refresh = cookies.find((c) => c.name === 'credx_refresh');
  expect(refresh).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/v1/auth' });
});
