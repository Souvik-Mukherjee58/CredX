// Two people working on the same records, each in their own browser context. Data is SYNTHETIC.
import { test, expect } from '@playwright/test';
import { createWorld } from './world.js';
import { acceptDialogs } from './helpers.js';

test.beforeEach(() => test.setTimeout(240_000)); // the public auth routes share a budget: may wait out a window or two

/** A second browser, signed in as a new member. @param {import('@playwright/test').Browser} browser @param {Awaited<ReturnType<typeof createWorld>>} world @param {string} role @param {string} name */
async function colleague(browser, world, role, name) {
  const context = await browser.newContext();
  await world.member(role, name, context.request);
  const page = await context.newPage();
  acceptDialogs(page);
  return page;
}

test('two people edit one borrower: the second is told, keeps the text, and saves on top', async ({
  page,
  browser,
}) => {
  const world = await createWorld(page.request, 'conflict');
  const { id } = await world.borrower();
  const other = await colleague(browser, world, 'CREDIT_ANALYST', 'Ravi Example');
  for (const p of [page, other]) {
    await p.goto(`/borrowers/${id}/edit`);
    await expect(p.getByLabel('Full name')).toHaveValue('Asha Example');
  }
  await other.getByLabel('Full name').fill('Asha R Example');
  await other.getByLabel('Employment').selectOption('Retired');
  await other.getByRole('button', { name: 'Save' }).click();
  await expect(other.getByRole('heading', { name: 'Asha R Example' })).toBeVisible();

  await page.getByLabel('Full name').fill('Asha Typed Here');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('Someone else changed this');
  await page.getByRole('button', { name: 'Load the latest data' }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('Asha Typed Here');
  await expect(page.getByText('Saved by someone else meanwhile: Asha R Example')).toBeVisible();
  await expect(page.getByLabel('Employment')).toHaveValue('RETIRED');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Typed Here' })).toBeVisible();
  await expect(page.getByText('Retired')).toBeVisible();
  await other.context().close();
});

test('a case is approved with conditions, and is approved once they are met', async ({ page, browser }) => {
  const world = await createWorld(page.request, 'conditions');
  const { caseId, referenceNo } = await world.queuedCase();
  const underwriter = await colleague(browser, world, 'UNDERWRITER', 'Uma Example');
  await underwriter.goto('/underwriting');
  await underwriter.getByRole('link', { name: referenceNo }).click();
  await underwriter.getByRole('button', { name: 'Claim case' }).click();
  await underwriter.getByLabel('Decision', { exact: true }).selectOption('Approve with conditions');
  await underwriter.getByLabel('Reason codes').fill('income_verified');
  await underwriter.getByRole('button', { name: 'Record decision' }).click();
  await expect(underwriter.getByText('A conditional approval needs at least one condition')).toBeVisible();
  await underwriter.getByLabel('Conditions (one per line)').fill('Latest salary slip\nGuarantor signature');
  await underwriter.getByRole('button', { name: 'Record decision' }).click();
  const decisions = underwriter.getByRole('table', { name: 'Decisions' });
  await expect(decisions).toContainText('Approved with conditions');
  await expect(decisions).toContainText('Latest salary slip; Guarantor signature');
  await expect(decisions).toContainText('Uma Example');

  await page.goto(`/underwriting/${caseId}`);
  acceptDialogs(page);
  await page.getByLabel('How the conditions were met').fill('Both papers received');
  await page.getByRole('button', { name: 'Confirm conditions met' }).click();
  await expect(page.getByText(/Conditions met/)).toBeVisible();
  await page.getByRole('link', { name: referenceNo }).click();
  await expect(page.getByRole('table', { name: 'State history' })).toContainText('Conditions met');
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  await underwriter.context().close();
});

test('a case handed to someone else leaves the first person and reaches the second', async ({
  page,
  browser,
}) => {
  const world = await createWorld(page.request, 'handover');
  const { caseId, referenceNo } = await world.queuedCase();
  const first = await colleague(browser, world, 'UNDERWRITER', 'Uma Example');
  const second = await colleague(browser, world, 'UNDERWRITER', 'Vikram Example');
  await first.goto(`/underwriting/${caseId}`);
  await first.getByRole('button', { name: 'Claim case' }).click();
  await first.getByLabel('Reason codes').fill('income_verified');

  await page.goto(`/underwriting/${caseId}`);
  const panel = page.getByRole('region', { name: 'Assign' });
  await panel.getByLabel('Assign to').selectOption('Vikram Example');
  await panel.getByRole('button', { name: 'Assign case' }).click();
  await expect(page.getByRole('definition').filter({ hasText: 'Vikram Example' })).toBeVisible();

  await first.getByRole('button', { name: 'Record decision' }).click();
  await expect(first.getByRole('alert')).toBeVisible();
  await expect(first.getByRole('table', { name: 'Decisions' })).toContainText('Nothing here yet.');

  await second.goto('/underwriting');
  await second.getByLabel('Cases', { exact: true }).selectOption('My cases');
  await second.getByRole('link', { name: referenceNo }).click();
  await expect(second.getByRole('button', { name: 'Record decision' })).toBeVisible();
  await first.goto('/underwriting');
  await first.getByLabel('Cases', { exact: true }).selectOption('My cases');
  await expect(first.getByText('Nothing here yet.')).toBeVisible();
  await first.context().close();
  await second.context().close();
});
