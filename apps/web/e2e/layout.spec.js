// Every page at the width of a phone, a tablet and a desktop (NFR-ACC-01): the page itself never scrolls sideways, the
// navigation can be reached, and the keyboard alone is enough, with the focus always visible.
import { test, expect } from '@playwright/test';
import { createWorld } from './world.js';
import { logInPolitely, openInApp } from './helpers.js';

const WIDTHS = [360, 768, 1280];

/** What sticks out on the right of the window, if the page scrolls sideways. @param {import('@playwright/test').Page} page */
const overflow = (page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    return [...document.querySelectorAll('body *')]
      .filter((e) => e.getBoundingClientRect().right > width + 1 && !e.closest('[role=group]'))
      .map((e) => `${e.tagName}.${e.className} ${e.textContent?.slice(0, 30)}`)
      .slice(0, 5)
      .concat('the page scrolls sideways');
  });

test('no page scrolls sideways on a phone, a tablet or a desktop', async ({ page, request }) => {
  test.setTimeout(300_000); // seeding and the log-in may wait out a rate-limit window
  const world = await createWorld(request, 'layout');
  const queued = await world.queuedCase();
  const draft = await world.application({
    borrowerId: (await world.post('/borrowers/search', { pan: 'ABCDE1234F' }))[0].id,
    productId: (await world.product()).id,
  });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/login', '/register', '/invitations/accept']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await overflow(page), `${path} at ${width}`).toEqual([]);
    }
  }
  await logInPolitely(page, world.owner);
  /** @type {[string, string | RegExp][]} */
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
    ['/underwriting', 'Underwriting queue'],
    [`/underwriting/${queued.caseId}`, /^Case /],
    ['/products', 'Loan products'],
    ['/tools/calculators', 'Calculators'],
    ['/settings/organization', 'Organization'],
    ['/settings/users', 'Users'],
    ['/account', 'Your account'],
    ['/nowhere', 'Page not found'],
  ];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, heading] of pages) {
      await openInApp(page, path, heading);
      await expect(page.getByText(/^Loading/)).toHaveCount(0);
      expect(await overflow(page), `${path} at ${width}`).toEqual([]);
    }
  }
});

test('the keyboard alone opens the menu on a phone, chooses a page and sees where it is', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000); // seeding and the log-in may wait out a rate-limit window
  const world = await createWorld(request, 'keys');
  await page.setViewportSize({ width: 360, height: 800 });
  await logInPolitely(page, world.owner);
  const link = page.getByRole('link', { name: 'Borrowers', exact: true });
  await expect(link).toBeHidden();
  /** Tabs until this has the focus, and checks that every stop can be seen. @param {import('@playwright/test').Locator} target */
  const tabTo = async (target) => {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => {
        const e = document.activeElement;
        return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'solid';
      });
      expect(outline).toBe('solid');
      if (await target.evaluate((e) => e === document.activeElement)) return;
    }
    throw new Error('the keyboard never reached it');
  };
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await tabTo(page.getByRole('button', { name: 'Menu' }));
  await page.keyboard.press('Enter');
  await expect(link).toBeVisible();
  await tabTo(link);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Borrowers' })).toBeFocused();
  await expect(link).toBeHidden();
  await expect(page).toHaveTitle('Borrowers · CredX');
});
