import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const SHOTS = fileURLToPath(new URL('../../../docs/evidence/sde-1/screenshots/', import.meta.url));

/** Fails on any serious or critical axe violation (NFR-ACC-01), then saves a screenshot named by journey step. */
export async function checkpoint(page, name, shotsDir = SHOTS) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.screenshot({ path: `${shotsDir}${name}.png`, fullPage: true });
}

export const unique = () => Math.random().toString(36).slice(2, 8);
export const PASSWORD = 'correct-horse-battery-staple';

/**
 * POST through the API context; on 429 it waits for Retry-After once, as a client should. The public auth routes
 * share one IP budget of 10 calls a minute, and the specs run back to back from one IP.
 * @param {import('@playwright/test').APIRequestContext} request @param {string} url @param {Record<string, unknown>} options
 */
export async function postPolitely(request, url, options) {
  const res = await request.post(url, options);
  if (res.status() !== 429) return res;
  const wait = Math.min(Number(res.headers()['retry-after'] ?? '60'), 61);
  await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  return request.post(url, options);
}

/**
 * Logs in through the UI. When the shared auth budget (10 calls per IP per minute) is spent, it waits for the next
 * window once, as a user told to retry later would; the limit itself is unchanged. Callers need a test timeout that
 * leaves room for one 61 s wait.
 * @param {import('@playwright/test').Page} page @param {{ email: string, password: string }} who
 */
export async function logInPolitely(page, who) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  const dashboard = page.getByRole('heading', { name: 'Dashboard' });
  const limited = page.getByText('Too many requests; retry later.');
  await expect(dashboard.or(limited)).toBeVisible();
  if (await limited.isVisible()) {
    await page.waitForTimeout(61_000);
    await page.getByRole('button', { name: 'Log in' }).click();
  }
  await expect(dashboard).toBeVisible();
}
