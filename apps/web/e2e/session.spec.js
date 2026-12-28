// Sessions as people meet them: a shared computer, a session that ends while reading, a network that comes and goes, and
// a changed password. Data is SYNTHETIC. A page starts signed in when its own context registered or joined.
import { test, expect } from '@playwright/test';
import { createWorld } from './world.js';
import { acceptDialogs, fillLogIn, PASSWORD, submitPolitely } from './helpers.js';

test.beforeEach(() => test.setTimeout(240_000)); // the public auth routes share a budget: may wait out a window or two

test('after a log-out the next person starts at the beginning and sees only their own organization', async ({
  page,
  browser,
}) => {
  const first = await createWorld(page.request, 'first');
  const borrower = await first.borrower();
  const elsewhere = await browser.newContext();
  const second = await createWorld(elsewhere.request, 'second');

  await page.goto(`/borrowers/${borrower.id}`);
  await expect(page.getByRole('heading', { name: 'Asha Example' })).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await fillLogIn(page, second.owner);

  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(second.tag);
  await page.getByRole('link', { name: 'Borrowers' }).click();
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
  await page.goto(`/borrowers/${borrower.id}`);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText('Asha Example')).toHaveCount(0);
  await elsewhere.close();
});

test('an expired session asks for the password and returns to the same page', async ({ page }) => {
  const world = await createWorld(page.request, 'expired');
  await page.clock.install();
  await page.goto('/applications?from=mail');
  await expect(page.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await page.context().clearCookies(); // the server knows this session no longer
  await page.clock.fastForward('15:00'); // the access token runs out
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await fillLogIn(page, world.owner);
  await expect(page.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await expect(page).toHaveURL(/\/applications\?from=mail$/);
});

test('without a network nothing is lost, and it works again when the network does', async ({
  page,
  context,
}) => {
  const world = await createWorld(page.request, 'offline');
  await world.borrower();
  await page.goto('/borrowers');
  await page.getByRole('link', { name: 'Asha Example' }).click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Full name').fill('Asha Renamed');

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('CredX could not be reached');
  await expect(page.getByLabel('Full name')).toHaveValue('Asha Renamed');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Renamed' })).toBeVisible();

  // A page never opened before needs its code from the server too.
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Products' }).click();
  await expect(page.getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { name: 'Loan products' })).toBeVisible();
});

test('a changed password logs out the other devices, and only the new one works', async ({
  page,
  browser,
}) => {
  acceptDialogs(page);
  const world = await createWorld(page.request, 'password');
  const laptop = await browser.newContext();
  const other = await laptop.newPage();
  await other.goto('/login');
  await fillLogIn(other, world.owner);
  await expect(other.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  const changed = `${PASSWORD}-2`;
  await page.goto('/account');
  await page.getByLabel('Current password').fill('not-my-password');
  await page.getByLabel('New password', { exact: true }).fill(changed);
  await page.getByLabel('New password again').fill(changed);
  const button = page.getByRole('button', { name: 'Change password' });
  await submitPolitely(page, button, 'password');
  await expect(page.getByLabel('Current password')).toHaveAccessibleDescription(/Not accepted/);
  await page.getByLabel('Current password').fill(PASSWORD);
  await submitPolitely(page, button, 'password');
  await expect(page.getByText('Password changed. Your other devices are logged out.')).toBeVisible();

  // The laptop's page is still open: its next request ends the session there, without a reload.
  await other.getByRole('link', { name: 'Borrowers' }).click();
  await expect(other.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await expect(other.getByRole('alert')).toContainText('Your session has ended');
  await fillLogIn(other, world.owner);
  await expect(other.getByText('Authentication failed.')).toBeVisible();
  // Back to the page the person had opened when the session ended.
  await fillLogIn(other, { ...world.owner, password: changed });
  await expect(other.getByRole('heading', { name: 'Borrowers' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await laptop.close();
});
