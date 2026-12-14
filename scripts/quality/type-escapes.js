// CI ratchet for type escapes in apps/*/src and packages/*/src (quality run 1.2).
// Fails when a count rises above its ceiling. Ceilings only ever go down: lower one when the count falls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSourceFiles } from './architecture.js';
import { scanTypeEscapes } from './type-escapes-core.js';

/** @type {Record<import('./type-escapes-core.js').EscapeKind, number>} */
export const CEILINGS = { looseType: 0, cast: 0, suppression: 0 };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dirs = ['apps', 'packages'].flatMap((top) =>
  fs
    .readdirSync(path.join(root, top), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, top, d.name, 'src')),
);
const files = dirs.flatMap((d) => listSourceFiles(d));
const { findings, counts } = scanTypeEscapes(
  files.map((f) => ({
    file: path.relative(root, f).split(path.sep).join('/'),
    source: fs.readFileSync(f, 'utf8'),
  })),
);
for (const e of findings)
  console.log(`${e.file}:${e.line} ${e.kind} ${e.text.replace(/\s+/g, ' ').slice(0, 100)}`);
const over = Object.entries(counts).filter(([k, n]) => n > CEILINGS[k]);
console.log(
  `files=${files.length} looseType=${counts.looseType} cast=${counts.cast} suppression=${counts.suppression}`,
);
for (const [k, n] of over) console.log(`ERROR ${k}=${n} is above its ceiling of ${CEILINGS[k]}`);
process.exit(over.length > 0 ? 1 : 0);
