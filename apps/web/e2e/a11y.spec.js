// Accessibility scan of every SDE-1 page (NFR-ACC-01): axe finds no serious or critical violation.
// Data is SYNTHETIC and created through the API of the running stack.
import { test, expect } from '@playwright/test';
import { expectAccessible, logInPolitely, openInApp } from './helpers.js';
import { createWorld } from './world.js';

/**
 * Opens a page and runs axe. Signed-in pages are opened by in-app navigation.
 * @param {import('@playwright/test').Page} page @param {string} path @param {string | RegExp} heading
 * @param {{ inApp?: boolean }} [opts]
 */
async function scan(page, path, heading, opts = {}) {
  if (opts.inApp) await openInApp(page, path, heading);
  else await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
  await expectAccessible(page, path);
}

test('every page has no serious or critical axe violation', async ({ page, request }) => {
  test.setTimeout(300_000); // twenty pages, each with a full axe run, and up to two rate-limit waits
  await scan(page, '/register', 'Register your organization');
  await scan(page, '/login', 'Log in');
  await scan(page, '/invitations/accept', 'Accept invitation');
  await scan(page, '/password-reset', 'Set a new password');
  await scan(page, `/password-reset#token=${'A'.repeat(43)}`, 'Set a new password');
  await expect(page.getByLabel('New password again')).toBeVisible();
  const world = await createWorld(request, 'a11y');
  const queued = await world.queuedCase();
  const draft = await world.application({
    borrowerId: (await world.post('/borrowers/search', { pan: 'ABCDE1234F' }))[0].id,
    productId: (await world.product()).id,
  });
  await logInPolitely(page, world.owner);

  const pages = [
    ['/', 'Dashboard'],
    ['/borrowers', 'Borrowers'],
    ['/borrowers/new', 'New borrower'],
    [`/borrowers/${draft.borrowerId}`, 'Asha Example'],
    [`/borrowers/${draft.borrowerId}/edit`, 'Edit borrower'],
    ['/applications', 'Applications'],
    ['/applications/new', 'New application'],
    [`/applications/${draft.id}`, /^Application APP-/],
    [`/applications/${draft.id}/edit`, /^Edit application/],
    ['/products', 'Loan products'],
    ['/tools/calculators', 'Calculators'],
    ['/settings/organization', 'Organization'],
    ['/settings/users', 'Users'],
    ['/underwriting', 'Underwriting queue'],
    [`/underwriting/${queued.caseId}`, /^Case /],
    ['/account', 'Your account'],
    ['/nowhere', 'Page not found'],
  ];
  for (const [path, heading] of pages) await scan(page, String(path), heading, { inApp: true });
});

test('a page that is loading, that failed or that is refused has no serious axe violation either', async ({
  page,
}) => {
  test.setTimeout(240_000); // registration may wait out a rate-limit window
  await createWorld(page.request, 'a11y-states');
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  await page.route(/\/api\/v1\/loan-applications(\?|$)/, async (route) => {
    await held;
    await route.abort('failed');
  });
  await page.goto('/applications');
  await expect(page.getByText('Loading applications…')).toBeVisible();
  await expectAccessible(page, 'loading');
  release();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expectAccessible(page, 'failed');

  await page.goto('/borrowers/01900000-0000-7000-8000-000000000001');
  await expect(page.getByRole('alert')).toBeVisible();
  await expectAccessible(page, 'not found');

  await page.goto('/borrowers/new');
  await page.getByRole('button', { name: 'Create borrower' }).click();
  await expect(page.getByLabel('PAN')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page, 'a refused form');

  await page.route('**/assets/**', (route) => route.abort('failed'));
  await page.getByRole('link', { name: 'Products' }).click();
  await expect(page.getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible();
  await expectAccessible(page, 'code not loaded');
});
