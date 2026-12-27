// A credit analyst on a phone: from the menu to a new borrower, an application, and its submission, by touch.
import { test, expect } from '@playwright/test';
import { createWorld } from './world.js';
import { acceptDialogs, expectAccessible } from './helpers.js';

test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

test('a new borrower and a submitted application, on a phone', async ({ page, browser }) => {
  test.setTimeout(240_000); // the public auth routes share a budget: may wait out a window or two
  acceptDialogs(page);
  const office = await browser.newContext();
  const world = await createWorld(office.request, 'mobile');
  const product = await world.product();
  await world.member('CREDIT_ANALYST', 'Ravi Example', page.request);

  /** @param {string} name */
  const choose = async (name) => {
    await page.getByRole('button', { name: 'Menu' }).tap();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).tap();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  };
  await page.goto('/');
  await choose('Borrowers');
  await page.getByRole('link', { name: 'New borrower' }).tap();
  await page.getByLabel('Full name').fill('Meera Example');
  await page.getByLabel('Date of birth').fill('1991-02-03');
  await page.getByLabel('PAN').fill('ABCDE1234F');
  await page.getByLabel('Declared monthly income (₹)').fill('75000');
  await expectAccessible(page, 'new borrower on a phone');
  await page.getByRole('button', { name: 'Create borrower' }).tap();
  await expect(page.getByRole('heading', { name: 'Meera Example' })).toBeVisible();
  await expect(page.getByText('3 Feb 1991')).toBeVisible();

  await choose('Applications');
  await page.getByRole('link', { name: 'New application' }).tap();
  await page.getByLabel('Borrower', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Loan product').selectOption(product.id);
  await page.getByLabel('Amount (₹)').fill('500000');
  await page.getByLabel('Tenure (months)').fill('36');
  await page.getByLabel('Purpose').fill('Home renovation');
  await page.getByRole('button', { name: 'Create application' }).tap();
  await expect(page.getByRole('heading', { name: /^Application APP-/ })).toBeVisible();
  await page.getByRole('button', { name: 'Submit application' }).tap();
  await expect(page.getByText('Submitted').first()).toBeVisible();
  await expectAccessible(page, 'submitted application on a phone');
  await office.close();
});
