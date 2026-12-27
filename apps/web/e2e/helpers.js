// What the browser suite shares: names, the wait the server asks for when a budget is spent, log-in, axe.
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const SHOTS = fileURLToPath(new URL('../../../docs/evidence/sde-1/screenshots/', import.meta.url));

/** Fails on any serious or critical axe violation (NFR-ACC-01). @param {import('@playwright/test').Page} page @param {string} [where] */
export async function expectAccessible(page, where = '') {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    serious.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

/** An axe scan, then a screenshot named by journey step. @param {import('@playwright/test').Page} page @param {string} name */
export async function checkpoint(page, name, shotsDir = SHOTS) {
  await expectAccessible(page, name);
  await page.screenshot({ path: `${shotsDir}${name}.png`, fullPage: true });
}

/** Says yes to every confirmation, as someone who means it. @param {import('@playwright/test').Page} page */
export const acceptDialogs = (page) => page.on('dialog', (dialog) => dialog.accept());

export const unique = () => Math.random().toString(36).slice(2, 8);
export const PASSWORD = 'correct-horse-battery-staple';

/** Waits as long as a 429 says (Retry-After, at most one window). @param {Record<string, string>} headers */
const waitAsTold = (headers) =>
  new Promise((resolve) =>
    setTimeout(resolve, Math.min(Number(headers['retry-after'] ?? '60') + 1, 61) * 1000),
  );

/**
 * POST through the API context; on 429 it waits for Retry-After and tries again, as a client should, for as long as the
 * test's own timeout allows (no fixed number of waits: a slow run can meet the window twice). The public auth routes
 * share one IP budget of 10 calls a minute, and the specs run back to back from one IP.
 * @param {import('@playwright/test').APIRequestContext} request @param {string} url @param {Record<string, unknown>} options
 */
export async function postPolitely(request, url, options) {
  for (;;) {
    const res = await request.post(url, options);
    if (res.status() !== 429) return res;
    await waitAsTold(res.headers());
  }
}

/**
 * Clicks a button that calls a public auth route. While the shared budget is spent it waits as long as the server says
 * and clicks again, as a person told to retry later would; the limit itself is unchanged. Callers need a test timeout
 * that leaves room for the waits.
 * @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} button @param {string} route
 */
export async function submitPolitely(page, button, route) {
  for (;;) {
    const answer = page.waitForResponse((r) => r.url().endsWith(`/api/v1/auth/${route}`));
    await button.click();
    const res = await answer;
    if (res.status() !== 429) return;
    await waitAsTold(res.headers());
  }
}

/** Fills and sends the log-in form on the screen. @param {import('@playwright/test').Page} page @param {{ email: string, password: string }} who */
export async function fillLogIn(page, who) {
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await submitPolitely(page, page.getByRole('button', { name: 'Log in' }), 'login');
}

/** Logs in from the login page and arrives at the dashboard. @param {import('@playwright/test').Page} page @param {{ email: string, password: string }} who */
export async function logInPolitely(page, who) {
  await page.goto('/login');
  await fillLogIn(page, who);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

/**
 * Goes to a path as a link would (history push): a full reload would start the app again.
 * @param {import('@playwright/test').Page} page @param {string} path @param {string | RegExp} heading
 */
export async function openInApp(page, path, heading) {
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
}
