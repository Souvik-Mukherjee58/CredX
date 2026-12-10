// CLI for the architecture checks. Exit 1 on any violation.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runChecks, MAX_LINES } from './architecture.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const result = runChecks(repoRoot);
const rel = (/** @type {string} */ f) => path.relative(repoRoot, f);

for (const f of result.oversized) console.log(`ERROR ${rel(f.file)}: ${f.lines} lines (max ${MAX_LINES})`);
for (const c of result.cycles) console.log(`ERROR import cycle: ${c.map(rel).join(' -> ')}`);
for (const b of result.boundaries)
  console.log(`ERROR ${rel(b.file)} imports ${rel(b.target)}; use the module index.js`);
const errors = result.oversized.length + result.cycles.length + result.boundaries.length;
console.log(
  `files=${result.files} oversized=${result.oversized.length} cycles=${result.cycles.length} boundaries=${result.boundaries.length}`,
);
process.exit(errors > 0 ? 1 : 0);
