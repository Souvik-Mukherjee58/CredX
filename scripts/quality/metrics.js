// Code metrics for the quality baseline and the final report (docs/quality/).
// Counts only; it changes nothing. Output: JSON on stdout.
// Usage: node scripts/quality/metrics.js > docs/evidence/<phase>/metrics.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSourceFiles } from './architecture.js';
import { scanTypeEscapes } from './type-escapes-core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rel = (/** @type {string} */ f) => path.relative(root, f).split(path.sep).join('/');

/** @param {string} file */
const read = (file) => fs.readFileSync(file, 'utf8');
/** @param {string} file */
const lineCount = (file) => read(file).split('\n').length;

/** Source areas reported one row each. */
const SOURCE_DIRS = ['apps/api/src', 'apps/web/src', 'packages/contracts/src'];

/** @param {string} file @returns {string} the reporting group of a source file */
function groupOf(file) {
  const r = rel(file);
  const mod = /^apps\/api\/src\/modules\/([^/]+)\//.exec(r);
  if (mod) return `api/modules/${mod[1]}`;
  const api = /^apps\/api\/src\/([^/]+)\//.exec(r);
  if (api) return `api/${api[1]}`;
  if (r.startsWith('apps/api/src/')) return 'api/(root)';
  const web = /^apps\/web\/src\/([^/]+)\//.exec(r);
  if (web) return `web/${web[1]}`;
  if (r.startsWith('apps/web/src/')) return 'web/(root)';
  return 'contracts';
}

/** @param {string[]} files */
function sourceByGroup(files) {
  /** @type {Record<string, {files: number, lines: number}>} */
  const out = {};
  for (const f of files) {
    const g = groupOf(f);
    out[g] ??= { files: 0, lines: 0 };
    out[g].files += 1;
    out[g].lines += lineCount(f);
  }
  return out;
}

const TEST_CASE = /^\s*(?:it|test)(?:\.each\([^)]*\))?\s*\(/gm;

/** @param {string} r relative path @returns {string} */
function testTypeOf(r) {
  const api = /^apps\/api\/tests\/([^/]+)\//.exec(r);
  if (api) return `api-${api[1]}`;
  if (r.startsWith('packages/contracts/tests/')) return 'contracts-unit';
  if (r.startsWith('apps/web/e2e/')) return 'web-e2e';
  if (r.startsWith('apps/web/')) return 'web-component';
  if (r.startsWith('scripts/')) return 'scripts-unit';
  return 'other';
}

function testInventory() {
  const files = ['apps', 'packages', 'scripts']
    .flatMap((d) => listSourceFiles(path.join(root, d)))
    .filter((f) => /\.(test|spec)\.jsx?$/.test(f));
  /** @type {Record<string, {files: number, cases: number}>} */
  const out = {};
  for (const f of files) {
    const t = testTypeOf(rel(f));
    out[t] ??= { files: 0, cases: 0 };
    out[t].files += 1;
    out[t].cases += (read(f).match(TEST_CASE) ?? []).length;
  }
  return out;
}

/** @param {string[]} files */
function consoleCalls(files) {
  return files.flatMap((f) =>
    read(f)
      .split('\n')
      .flatMap((line, i) => (/\bconsole\.\w+\(/.test(line) ? [`${rel(f)}:${i + 1}`] : [])),
  );
}

const sources = SOURCE_DIRS.flatMap((d) => listSourceFiles(path.join(root, d)));
const sizes = sources.map((f) => ({ file: rel(f), lines: lineCount(f) }));
const escapes = scanTypeEscapes(sources.map((f) => ({ file: rel(f), source: read(f) })));

const report = {
  measuredAt: new Date().toISOString(),
  source: {
    files: sources.length,
    lines: sizes.reduce((s, f) => s + f.lines, 0),
    byGroup: sourceByGroup(sources),
  },
  tests: testInventory(),
  filesOver250: sizes.filter((f) => f.lines > 250),
  filesOver300: sizes.filter((f) => f.lines > 300),
  typeEscapes: { counts: escapes.counts, total: escapes.findings.length },
  consoleCalls: consoleCalls(sources),
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
