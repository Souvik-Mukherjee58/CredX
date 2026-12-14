// Coverage per package from coverage/coverage-summary.json (written by `vitest run --coverage`).
// Usage: node scripts/quality/coverage-by-package.js [--json]
import fs from 'node:fs';

const GROUPS = [
  ['apps/api/src', /apps\/api\/src\//],
  ['packages/contracts/src', /packages\/contracts\/src\//],
  ['packages/contracts money+finance', /packages\/contracts\/src\/(money|finance)\.js$/],
  ['apps/web/src', /apps\/web\/src\//],
  ['apps/web/src api+hooks+forms', /apps\/web\/src\/(api|hooks|forms)\//],
];

const summary = JSON.parse(fs.readFileSync('coverage/coverage-summary.json', 'utf8'));
const files = Object.entries(summary).filter(([k]) => k !== 'total');

/** @param {RegExp} re */
function aggregate(re) {
  const t = { lines: [0, 0], branches: [0, 0], functions: [0, 0] };
  for (const [file, v] of files) {
    if (!re.test(file.split('\\').join('/'))) continue;
    for (const k of /** @type {const} */ (['lines', 'branches', 'functions'])) {
      t[k][0] += v[k].covered;
      t[k][1] += v[k].total;
    }
  }
  /** @param {number[]} p */
  const pct = ([c, n]) => (n === 0 ? 100 : Math.floor((10000 * c) / n) / 100);
  return { lines: pct(t.lines), branches: pct(t.branches), functions: pct(t.functions), counts: t };
}

const result = Object.fromEntries(GROUPS.map(([name, re]) => [name, aggregate(re)]));
if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
else
  for (const [name, r] of Object.entries(result))
    console.log(`${name.padEnd(34)} lines ${r.lines}%  branches ${r.branches}%  functions ${r.functions}%`);
