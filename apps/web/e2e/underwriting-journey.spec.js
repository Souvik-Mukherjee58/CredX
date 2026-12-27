// Underwriting journey through the UI (SDE-3 hardening, task 4), with axe on every screen: an owner assesses a
// submitted application (no model serves, so REFER), claims the case, refers it to a checker and cannot check it
// themselves; a senior underwriter, a different person, approves it as checker and the application is APPROVED.
// Setup that is not under test (organization, member, borrower, product, submitted application) goes through the API.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { acceptDialogs, checkpoint, logInPolitely } from './helpers.js';
import { createWorld } from './world.js';

const SHOTS = fileURLToPath(new URL('../../../docs/evidence/sde-3/screenshots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const shot = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ name) =>
  checkpoint(page, name, SHOTS);

test('UW assess, claim, refer to a checker, and a different senior underwriter approves', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000); // may wait out a rate-limit window (Retry-After)
  acceptDialogs(page);
  const world = await createWorld(request, 'uw');
  const { owner } = world;
  const senior = await world.member('SENIOR_UNDERWRITER', 'Vikram Example');
  const draft = await world.application({
    borrowerId: (await world.borrower()).id,
    productId: (await world.product()).id,
  });
  const { id: appId } = await world.submit(draft);

  await logInPolitely(page, owner);
  await page.goto(`/applications/${appId}`);
  await expect(page.getByRole('heading', { name: /^Application APP-/ })).toBeVisible();
  await page.getByLabel('Monthly obligations (₹)').fill('15000');
  await page.getByLabel('Credit history (months)').fill('60');
  await page.getByLabel('Delinquencies in 24 months').fill('0');
  await page.getByLabel('Credit utilization (0 to 1.5)').fill('0.3');
  await page.getByLabel('Enquiries in 6 months').fill('1');
  await shot(page, 'UW-01-assessment-form');
  await page.getByRole('button', { name: 'Run assessment' }).click();
  await expect(page.getByText('Recommendation: refer to a person.')).toBeVisible();
  await page.getByRole('link', { name: 'Open the case' }).click();

  await expect(page.getByRole('heading', { name: /^Case / })).toBeVisible();
  const evidence = page.getByRole('region', { name: 'Score and reasons' });
  await expect(evidence).toContainText('Refer to a person');
  await expect(evidence).toContainText('Policy rules only');
  await shot(page, 'UW-02-case-queued');
  await page.getByRole('button', { name: 'Claim case' }).click();
  await expect(page.getByText('Claimed', { exact: true })).toBeVisible();

  await page.getByLabel('Decision', { exact: true }).selectOption('REFER_TO_CHECKER');
  await page.getByLabel('Reason codes').fill('above_limit');
  await shot(page, 'UW-03-decision-form');
  await page.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Waiting for a checker', { exact: true })).toBeVisible();
  // The maker gets no checker actions on their own referral (the API also refuses it with 422).
  await expect(page.getByRole('button', { name: 'Approve as checker' })).toHaveCount(0);
  await shot(page, 'UW-04-referred');
  const caseUrl = page.url();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await logInPolitely(page, senior);
  await page.getByRole('link', { name: 'Underwriting' }).click();
  await expect(page.getByRole('heading', { name: 'Underwriting queue' })).toBeVisible();
  await page.getByLabel('Status').selectOption('PENDING_APPROVAL');
  await expect(page.getByRole('link', { name: /^APP-/ }).first()).toBeVisible();
  await shot(page, 'UW-05-checker-queue');
  await page.goto(caseUrl);
  await page.getByRole('button', { name: 'Approve as checker' }).click();
  await expect(page.getByText('Decided', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Approved by a checker', exact: true })).toBeVisible();
  await shot(page, 'UW-06-checker-approved');

  await page.getByRole('link', { name: /^APP-/ }).click();
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Approved by a checker', exact: true })).toBeVisible();
  await shot(page, 'UW-07-application-approved');
});
