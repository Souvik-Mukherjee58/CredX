// Accessibility scan of every SDE-1 page (NFR-ACC-01): axe finds no serious or critical violation.
// Data is SYNTHETIC and created through the API of the running stack.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { unique, PASSWORD, postPolitely } from './helpers.js';

/**
 * Opens a page and runs axe. Signed-in pages are opened by in-app navigation (history push), as a user
 * would, because each full reload spends one call of the public /auth/refresh rate limit (10 per minute).
 * @param {import('@playwright/test').Page} page @param {string} path @param {string | RegExp} heading
 * @param {{ inApp?: boolean }} [opts]
 */
async function scan(page, path, heading, opts = {}) {
  if (opts.inApp)
    await page.evaluate((to) => {
      window.history.pushState({}, '', to);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, path);
  else await page.goto(path);
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
    [],
  );
}

/** @param {import('@playwright/test').APIRequestContext} request @param {string} token */
async function seed(request, token) {
  const headers = { Authorization: `Bearer ${token}` };
  const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });
  const product = await request.post('/api/v1/loan-products', {
    headers,
    data: {
      code: `A11Y-${unique().toUpperCase()}`,
      name: 'Personal loan',
      minAmount: inr('1000000'),
      maxAmount: inr('100000000'),
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.240000',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
    },
  });
  const borrower = await request.post('/api/v1/borrowers', {
    headers,
    data: {
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      pan: 'ABCDE1234F',
      employmentType: 'SALARIED',
    },
  });
  const p = (await product.json()).data;
  const b = (await borrower.json()).data;
  const app = await request.post('/api/v1/loan-applications', {
    headers,
    data: {
      borrowerId: b.id,
      productId: p.id,
      amount: inr('50000000'),
      tenureMonths: 36,
      purpose: 'Home renovation',
    },
  });
  return { borrowerId: b.id, applicationId: (await app.json()).data.id };
}

test('every page has no serious or critical axe violation', async ({ page, request }) => {
  test.setTimeout(180_000); // sixteen pages, each with a full axe run
  const tag = unique();
  const email = `a11y-${tag}@example.com`;
  await scan(page, '/register', 'Register your organization');
  await scan(page, '/login', 'Log in');
  await scan(page, '/invitations/accept', 'Accept invitation');
  const reg = await postPolitely(request, '/api/v1/auth/register-organization', {
    data: {
      organization: { name: `A11y Lender ${tag}`, slug: `a11y-${tag}` },
      owner: { fullName: 'Owner Example', email, password: PASSWORD },
    },
  });
  expect(reg.status()).toBe(201);
  const ids = await seed(request, (await reg.json()).data.accessToken);

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  const pages = [
    ['/', 'Dashboard'],
    ['/borrowers', 'Borrowers'],
    ['/borrowers/new', 'New borrower'],
    [`/borrowers/${ids.borrowerId}`, 'Asha Example'],
    [`/borrowers/${ids.borrowerId}/edit`, 'Edit borrower'],
    ['/applications', 'Applications'],
    ['/applications/new', 'New application'],
    [`/applications/${ids.applicationId}`, /^Application APP-/],
    [`/applications/${ids.applicationId}/edit`, /^Edit application/],
    ['/products', 'Loan products'],
    ['/tools/calculators', 'EMI calculator'],
    ['/settings/organization', 'Organization'],
    ['/settings/users', 'Users'],
  ];
  for (const [path, heading] of pages) await scan(page, String(path), heading, { inApp: true });
});
