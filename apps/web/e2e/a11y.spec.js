// Accessibility scan of every SDE-1 page (NFR-ACC-01): axe finds no serious or critical violation.
// Data is SYNTHETIC and created through the API of the running stack.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { logInPolitely, openInApp } from './helpers.js';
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
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
    [],
  );
}

test('every page has no serious or critical axe violation', async ({ page, request }) => {
  test.setTimeout(300_000); // twenty pages, each with a full axe run, and up to two rate-limit waits
  await scan(page, '/register', 'Register your organization');
  await scan(page, '/login', 'Log in');
  await scan(page, '/invitations/accept', 'Accept invitation');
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
