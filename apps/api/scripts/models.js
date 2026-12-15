// Model registry operations (FR-ML-04, ADR-0019): status, rollback to the previous version, or activation of an
// APPROVED version. Dry run by default: prints the registry that would be written. Each change is checked
// (only APPROVED versions serve, and every file must match its SHA-256) before it is written. Running API
// processes pick up the change on restart. Usage:
//   node scripts/models.js status | rollback [--execute] | activate <version> [--execute] [--dir <model dir>]
import { fileURLToPath } from 'node:url';
import { MODEL_DIR } from '../src/modules/scoring/index.js';
import {
  readRegistry,
  rollback,
  activate,
  writeRegistry,
  loadVerified,
  ModelIntegrityError,
} from '../src/modules/scoring/registry.js';

/** @param {string[]} args @param {string} defaultDir */
function dirOf(args, defaultDir) {
  const i = args.indexOf('--dir');
  return i > -1 ? args[i + 1] : defaultDir;
}

/** @param {import('../src/modules/scoring/registry.js').Registry} reg @param {string} version */
function entryFor(reg, version) {
  const entry = reg.models.find((m) => m.version === version);
  if (!entry) throw new ModelIntegrityError(`registry names version ${version}, which it does not list`);
  return entry;
}

/** @param {import('../src/modules/scoring/registry.js').Registry} reg */
const status = (reg) =>
  `active ${reg.active ?? 'none'}, previous ${reg.previous ?? 'none'}, shadow ${reg.shadow ?? 'none'}`;

/**
 * Runs one command and returns the lines to print. Throws ModelIntegrityError on a refused change.
 * @param {string[]} args @param {string} [defaultDir]
 */
export function run(args, defaultDir = MODEL_DIR) {
  const dir = dirOf(args, defaultDir);
  const reg = readRegistry(dir);
  const [command, version] = args;
  if (command === 'status') return [status(reg)];
  if (command !== 'rollback' && command !== 'activate')
    return ['usage: status | rollback | activate <version>'];
  const next = command === 'rollback' ? rollback(reg) : activate(reg, version);
  if (!args.includes('--execute'))
    return [`dry run: would set active ${next.active}, previous ${next.previous}`];
  // The models the new registry would serve must load (hash, schema, feature version) BEFORE it is written, so a
  // refused change leaves the old registry in place (G3-F-07).
  for (const v of [next.active, next.shadow]) if (v) loadVerified(dir, entryFor(next, v));
  writeRegistry(dir, next);
  return [`set active ${next.active}, previous ${next.previous}; restart the API to serve it`];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    for (const line of run(process.argv.slice(2))) process.stdout.write(`${line}\n`);
  } catch (err) {
    process.stderr.write(`refused: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
