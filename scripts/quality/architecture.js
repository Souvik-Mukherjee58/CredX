// Architecture checks used by CI (NFR-MNT-01, 05 System architecture "Module boundaries"):
// 1. no source file over 400 lines; 2. no import cycles; 3. modules import each other only through index.js.
// Built-in modules only, so it needs no package (eslint-plugin-boundaries and madge are not approved).
import fs from 'node:fs';
import path from 'node:path';

export const MAX_LINES = 400;
/** Stricter cap for production source (quality run 1.3); tests and scripts keep MAX_LINES. */
export const MAX_SOURCE_LINES = 250;
export const SOURCE_ROOTS = ['packages/contracts/src', 'apps/api/src', 'apps/web/src'];
const SOURCE_EXT = /\.(js|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'coverage', 'dist', 'test-results', 'playwright-report']);

/** @param {string} dir @returns {string[]} */
export function listSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) out.push(...listSourceFiles(full));
    else if (entry.isFile() && SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

/** @param {string} source @returns {string[]} relative import specifiers */
export function relativeImports(source) {
  const re =
    /(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
  /** @type {string[]} */
  const out = [];
  let m;
  while ((m = re.exec(source)) !== null) out.push(m[1] ?? m[2]);
  return out;
}

/** @param {string[]} files @param {number} [max] @returns {{file: string, lines: number, max: number}[]} */
export function oversizedFiles(files, max = MAX_LINES) {
  return files
    .map((file) => ({ file, lines: fs.readFileSync(file, 'utf8').split('\n').length }))
    .filter((f) => f.lines > max)
    .map((f) => ({ ...f, max }));
}

/** @param {string} from @param {string} spec */
function resolveImport(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [base, `${base}.js`, `${base}.jsx`, path.join(base, 'index.js')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** @param {string[]} files @returns {Map<string, string[]>} */
export function importGraph(files) {
  const graph = new Map();
  for (const file of files) {
    const deps = relativeImports(fs.readFileSync(file, 'utf8'))
      .map((spec) => resolveImport(file, spec))
      .filter((d) => d !== null);
    graph.set(path.resolve(file), deps);
  }
  return graph;
}

/** Finds every cycle with an iterative-friendly DFS. @param {Map<string, string[]>} graph @returns {string[][]} */
export function findCycles(graph) {
  /** @type {Map<string, number>} 0 = unvisited, 1 = on stack, 2 = done */
  const state = new Map();
  /** @type {string[][]} */
  const cycles = [];
  /** @type {string[]} */
  const stack = [];
  /** @param {string} node */
  const visit = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const dep of graph.get(node) ?? []) {
      const s = state.get(dep) ?? 0;
      if (s === 1) cycles.push([...stack.slice(stack.indexOf(dep)), dep]);
      else if (s === 0) visit(dep);
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of graph.keys()) if ((state.get(node) ?? 0) === 0) visit(node);
  return cycles;
}

/** @param {string} file @param {string} modulesRoot */
function moduleOf(file, modulesRoot) {
  const rel = path.relative(modulesRoot, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep)[0];
}

/**
 * A file inside module A may import module B only through B's index.js (facade rule).
 * @param {Map<string, string[]>} graph @param {string} modulesRoot
 * @returns {{file: string, target: string}[]}
 */
export function boundaryViolations(graph, modulesRoot) {
  const root = path.resolve(modulesRoot);
  /** @type {{file: string, target: string}[]} */
  const out = [];
  for (const [file, deps] of graph) {
    const own = moduleOf(file, root);
    if (own === null) continue;
    for (const dep of deps) {
      const target = moduleOf(dep, root);
      if (target === null || target === own) continue;
      if (path.resolve(root, target, 'index.js') !== dep) out.push({ file, target: dep });
    }
  }
  return out;
}

/** @param {string} repoRoot */
/** @param {string} repoRoot @param {string} file */
const isSource = (repoRoot, file) =>
  SOURCE_ROOTS.some((r) => path.resolve(file).startsWith(path.join(repoRoot, r) + path.sep));

export function runChecks(repoRoot) {
  const roots = [
    'packages/contracts/src',
    'apps/api/src',
    'apps/api/tests',
    'apps/api/scripts',
    'apps/web/src',
    'apps/web/e2e',
    'scripts',
  ];
  const files = roots.flatMap((r) => listSourceFiles(path.join(repoRoot, r)));
  const graph = importGraph(files);
  return {
    files: files.length,
    oversized: [
      ...oversizedFiles(files.filter((f) => !isSource(repoRoot, f))),
      ...oversizedFiles(
        files.filter((f) => isSource(repoRoot, f)),
        MAX_SOURCE_LINES,
      ),
    ],
    cycles: findCycles(graph),
    boundaries: boundaryViolations(graph, path.join(repoRoot, 'apps/api/src/modules')),
  };
}
