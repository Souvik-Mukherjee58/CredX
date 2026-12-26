// Underwriting journey through the UI (SDE-3 hardening, task 4), with axe on every screen: an owner assesses a
// submitted application (no model serves, so REFER), claims the case, refers it to a checker and cannot check it
// themselves; a senior underwriter, a different person, approves it as checker and the application is APPROVED.
// Setup that is not under test (organization, member, borrower, product, submitted application) goes through the API.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { checkpoint, unique, PASSWORD, postPolitely } from './helpers.js';

const SHOTS = fileURLToPath(new URL('../../../docs/evidence/sde-3/screenshots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const shot = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ name) =>
  checkpoint(page, name, SHOTS);

/** @param {import('@playwright/test').APIRequestContext} request */
async function seed(request) {
  const tag = unique();
  const owner = { email: `uw-owner-${tag}@example.com`, password: PASSWORD };
  const reg = await postPolitely(request, '/api/v1/auth/register-organization', {
    data: {
      organization: { name: `Underwriting Lender ${tag}`, slug: `uw-${tag}` },
      owner: { fullName: 'Owner Example', ...owner },
    },
  });
  expect(reg.status()).toBe(201);
  const auth = { Authorization: `Bearer ${(await reg.json()).data.accessToken}` };
  const post = async (/** @type {string} */ url, /** @type {unknown} */ data, headers = {}) => {
    const res = await request.post(`/api/v1${url}`, { data, headers: { ...auth, ...headers } });
    expect(res.ok(), `${url} ${res.status()}`).toBe(true);
    return (await res.json()).data;
  };
  const senior = { email: `uw-senior-${tag}@example.com`, password: PASSWORD };
  const inv = await post('/auth/invitations', { email: senior.email, role: 'SENIOR_UNDERWRITER' });
  const accepted = await postPolitely(request, '/api/v1/auth/invitations/accept', {
    data: { token: inv.acceptUrl.split('#token=')[1], fullName: 'Vikram Example', password: PASSWORD },
  });
  expect(accepted.status()).toBe(201);
  const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });
  const product = await post('/loan-products', {
    code: `UW${tag.toUpperCase()}`,
    name: 'Personal loan',
    minAmount: inr('1000000'),
    maxAmount: inr('100000000'),
    minTenureMonths: 6,
    maxTenureMonths: 60,
    minAnnualRate: '0.100000',
    maxAnnualRate: '0.240000',
    eligibleBorrowerTypes: ['INDIVIDUAL'],
  });
  const borrower = await post('/borrowers', {
    type: 'INDIVIDUAL',
    fullName: 'Asha Example',
    dateOfBirth: '1990-01-01',
    pan: 'ABCDE1234F',
    employmentType: 'SALARIED',
    declaredMonthlyIncome: inr('7500000'),
  });
  const app = await post('/loan-applications', {
    borrowerId: borrower.id,
    productId: product.id,
    amount: inr('50000000'),
    tenureMonths: 36,
    purpose: 'Home renovation',
  });
  await post(`/loan-applications/${app.id}/actions/submit`, {}, { 'If-Match': '"1"' });
  return { owner, senior, appId: app.id };
}

/** @param {import('@playwright/test').Page} page @param {{ email: string, password: string }} who */
async function logIn(page, who) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test('UW assess, claim, refer to a checker, and a different senior underwriter approves', async ({
  page,
  request,
}) => {
  const { owner, senior, appId } = await seed(request);

  await logIn(page, owner);
  await page.goto(`/applications/${appId}`);
  await expect(page.getByRole('heading', { name: /^Application APP-/ })).toBeVisible();
  await page.getByLabel('Monthly obligations (₹)').fill('15000');
  await page.getByLabel('Credit history (months)').fill('60');
  await page.getByLabel('Delinquencies in 24 months').fill('0');
  await page.getByLabel('Credit utilization (0 to 1.5)').fill('0.3');
  await page.getByLabel('Enquiries in 6 months').fill('1');
  await shot(page, 'UW-01-assessment-form');
  await page.getByRole('button', { name: 'Run assessment' }).click();
  await expect(page.getByRole('status')).toContainText('Assessment recorded: REFER.');
  await page.getByRole('link', { name: 'Open the case' }).click();

  await expect(page.getByRole('heading', { name: /^Case / })).toBeVisible();
  const evidence = page.getByRole('region', { name: 'Score and reasons' });
  await expect(evidence).toContainText('REFER');
  await expect(evidence).toContainText('POLICY_ONLY');
  await shot(page, 'UW-02-case-queued');
  await page.getByRole('button', { name: 'Claim case' }).click();
  await expect(page.getByText('CLAIMED')).toBeVisible();

  await page.getByLabel('Decision').selectOption('REFER_TO_CHECKER');
  await page.getByLabel('Reason codes').fill('above_limit');
  await shot(page, 'UW-03-decision-form');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('PENDING_APPROVAL')).toBeVisible();
  // The maker gets no checker actions on their own referral (the API also refuses it with 422).
  await expect(page.getByRole('button', { name: 'Approve as checker' })).toHaveCount(0);
  await shot(page, 'UW-04-referred');
  const caseUrl = page.url();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await logIn(page, senior);
  await page.getByRole('link', { name: 'Underwriting' }).click();
  await expect(page.getByRole('heading', { name: 'Underwriting queue' })).toBeVisible();
  await page.getByLabel('Status').selectOption('PENDING_APPROVAL');
  await expect(page.getByRole('link', { name: /^Case / }).first()).toBeVisible();
  await shot(page, 'UW-05-checker-queue');
  await page.goto(caseUrl);
  await page.getByRole('button', { name: 'Approve as checker' }).click();
  await expect(page.getByText('DECIDED')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'CHECKER_APPROVE', exact: true })).toBeVisible();
  await shot(page, 'UW-06-checker-approved');

  await page.getByRole('link', { name: /^APP-/ }).click();
  await expect(page.getByText('APPROVED').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'checker_approve', exact: true })).toBeVisible();
  await shot(page, 'UW-07-application-approved');
});
