// SDE-1 gate journey through the UI (03 "SDE-1 gate journey steps" G1-1 to G1-7), with axe on every screen.
import { test, expect } from '@playwright/test';
import { acceptDialogs, checkpoint, unique, PASSWORD, submitPolitely } from './helpers.js';

test('G1 register, log in, create a borrower and an application, retrieve, update and withdraw it', async ({
  page,
}) => {
  test.setTimeout(240_000); // the public auth routes share 10 calls a minute per IP: may wait out a window or two
  acceptDialogs(page);
  const tag = unique();
  const email = `owner-${tag}@example.com`;

  await page.goto('/register');
  await page.getByLabel('Organization name').fill(`Example Lender ${tag}`);
  await page.getByLabel('Organization handle').fill(`example-${tag}`);
  await page.getByLabel('Your full name').fill('Priya Example');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await checkpoint(page, 'G1-01-register');
  const dashboard = page.getByRole('heading', { name: 'Dashboard' });
  await submitPolitely(
    page,
    page.getByRole('button', { name: 'Create organization' }),
    'register-organization',
  );
  await expect(dashboard).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await checkpoint(page, 'G1-02-login');
  await submitPolitely(page, page.getByRole('button', { name: 'Log in' }), 'login');
  await expect(dashboard).toBeVisible();

  await page.getByRole('link', { name: 'Products' }).click();
  await page.getByLabel('Code').fill(`PL${tag.toUpperCase()}`);
  await page.getByLabel('Name', { exact: true }).fill('Personal loan');
  await page.getByLabel('Minimum amount (₹)').fill('10000');
  await page.getByLabel('Maximum amount (₹)').fill('1000000');
  await page.getByLabel('Minimum tenure (months)').fill('6');
  await page.getByLabel('Maximum tenure (months)').fill('60');
  await page.getByLabel('Minimum annual rate (%)').fill('10');
  await page.getByLabel('Maximum annual rate (%)').fill('24');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.getByRole('cell', { name: `PL${tag.toUpperCase()}` })).toBeVisible();
  await checkpoint(page, 'G1-03a-product-created');

  await page.getByRole('link', { name: 'Borrowers' }).click();
  await page.getByRole('link', { name: 'New borrower' }).click();
  await page.getByLabel('Full name').fill('Asha Example');
  await page.getByLabel('Date of birth').fill('1990-01-01');
  await page.getByLabel('PAN').fill('ABCDE1234F');
  await page.getByLabel('Mobile phone').fill('+910000000000');
  await page.getByLabel('Declared monthly income (₹)').fill('75000');
  await checkpoint(page, 'G1-03b-borrower-form');
  await page.getByRole('button', { name: 'Create borrower' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Example' })).toBeVisible();
  await expect(page.getByText('XXXXXX234F')).toBeVisible();
  await checkpoint(page, 'G1-03c-borrower-created');

  await page.getByRole('link', { name: 'Applications' }).click();
  await page.getByRole('link', { name: 'New application' }).click();
  await page.getByLabel('Borrower', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Loan product').selectOption({ index: 1 });
  await page.getByLabel('Amount (₹)').fill('500000');
  await page.getByLabel('Tenure (months)').fill('36');
  await page.getByLabel('Purpose').fill('Home renovation');
  await checkpoint(page, 'G1-04a-application-form');
  await page.getByRole('button', { name: 'Create application' }).click();
  await expect(page.getByRole('heading', { name: /^Application APP-/ })).toBeVisible();
  await expect(page.getByText('₹5,00,000.00')).toBeVisible();
  await checkpoint(page, 'G1-05-application-retrieved');

  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Amount (₹)').fill('600000');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('₹6,00,000.00')).toBeVisible();
  await checkpoint(page, 'G1-06-application-updated');

  await page.getByLabel('Reason for withdrawal').fill('Borrower postponed the renovation');
  await page.getByRole('button', { name: 'Withdraw' }).click();
  await expect(page.getByText('Withdrawn').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Withdrawn', exact: true }).first()).toBeVisible();
  await checkpoint(page, 'G1-07-application-withdrawn');

  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByText('Applications: Withdrawn')).toBeVisible();
  await checkpoint(page, 'G1-08-dashboard');
});
