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
