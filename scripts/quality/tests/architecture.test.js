import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  runChecks,
  findCycles,
  boundaryViolations,
  importGraph,
  relativeImports,
  oversizedFiles,
  MAX_LINES,
} from '../architecture.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('NFR-MNT-01 architecture rules', () => {
  it('NFR-MNT-01 the repository has no file over 400 lines, no import cycle and no boundary violation', () => {
    const r = runChecks(repoRoot);
    expect(r.files).toBeGreaterThan(20);
    expect(r.oversized).toEqual([]);
    expect(r.cycles).toEqual([]);
    expect(r.boundaries).toEqual([]);
  });

  it('NFR-MNT-01 the checks detect planted violations', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credx-arch-'));
    const mod = (/** @type {string} */ m) => path.join(dir, 'modules', m);
    fs.mkdirSync(mod('a'), { recursive: true });
    fs.mkdirSync(mod('b'), { recursive: true });
    fs.writeFileSync(
      path.join(mod('a'), 'index.js'),
      "import x from '../b/b.repository.js';\nexport default x;\n",
    );
    fs.writeFileSync(
      path.join(mod('b'), 'b.repository.js'),
      "import y from '../a/index.js';\nexport default y;\n",
    );
    fs.writeFileSync(path.join(dir, 'big.js'), '\n'.repeat(MAX_LINES + 1));
    const files = [path.join(mod('a'), 'index.js'), path.join(mod('b'), 'b.repository.js')];
    const graph = importGraph(files);
    expect(findCycles(graph)).toHaveLength(1);
    expect(boundaryViolations(graph, path.join(dir, 'modules'))).toHaveLength(1);
    expect(oversizedFiles([path.join(dir, 'big.js')])).toHaveLength(1);
    expect(oversizedFiles([path.join(dir, 'big.js')], MAX_LINES + 2)).toHaveLength(0);
    expect(oversizedFiles([path.join(dir, 'big.js')], 250)[0]).toMatchObject({ max: 250 });
    expect(relativeImports("const m = await import('./dyn.js');")).toEqual(['./dyn.js']);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
