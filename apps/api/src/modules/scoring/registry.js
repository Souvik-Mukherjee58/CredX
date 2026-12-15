// Model registry (FR-ML-01, FR-ML-04, ADR-0019): which exported scorecard serves, which runs in shadow, and the
// previous version for rollback. Every model file is checked against its recorded SHA-256 before use; a mismatch
// refuses the model, never serves it. Only an APPROVED version may serve; a CANDIDATE may run in shadow, where its
// result is recorded but never decides anything.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ModelDocument } from './scorer.js';
import { FEATURE_VERSION } from './records.js';

const Entry = z.strictObject({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  file: z.string().regex(/^[a-z0-9-]+\/\d+\.\d+\.\d+\.json$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.enum(['CANDIDATE', 'APPROVED', 'REJECTED', 'RETIRED']),
  note: z.string().optional(),
});
export const RegistryDocument = z.strictObject({
  name: z.string().min(1),
  active: z.string().nullable(),
  previous: z.string().nullable(),
  shadow: z.string().nullable(),
  models: z.array(Entry).min(1),
});
/** @typedef {z.output<typeof RegistryDocument>} Registry */
/** @typedef {z.output<typeof Entry>} RegistryEntry */
/** @typedef {import('./scorer.js').Model} Model */

export class ModelIntegrityError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ModelIntegrityError';
  }
}

/** @param {Registry} reg @param {string | null} version */
function entryOf(reg, version) {
  if (version === null) return null;
  const e = reg.models.find((m) => m.version === version);
  if (!e) throw new ModelIntegrityError(`registry names version ${version}, which it does not list`);
  return e;
}

/** Reads one model file, verifies its SHA-256, schema and version. @param {string} dir @param {RegistryEntry} entry @returns {Model} */
export function loadVerified(dir, entry) {
  const bytes = fs.readFileSync(path.join(dir, entry.file));
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== entry.sha256)
    throw new ModelIntegrityError(`model ${entry.version} failed its SHA-256 check; refusing to load it`);
  const model = ModelDocument.parse(JSON.parse(bytes.toString('utf8')));
  if (model.version !== entry.version)
    throw new ModelIntegrityError(`model file says ${model.version}, registry says ${entry.version}`);
  if (model.featureVersion !== FEATURE_VERSION)
    throw new ModelIntegrityError(
      `model ${entry.version} uses feature version ${model.featureVersion}; this API implements ${FEATURE_VERSION}`,
    );
  return model;
}

/** The registry rules: active must be APPROVED; shadow must be CANDIDATE or APPROVED; previous must be listed. @param {Registry} reg */
export function checkRules(reg) {
  const active = entryOf(reg, reg.active);
  if (active && active.status !== 'APPROVED')
    throw new ModelIntegrityError(
      `only an APPROVED version may serve; ${active.version} is ${active.status}`,
    );
  const shadow = entryOf(reg, reg.shadow);
  if (shadow && (shadow.status === 'REJECTED' || shadow.status === 'RETIRED'))
    throw new ModelIntegrityError(`a ${shadow.status} version may not run in shadow`);
  entryOf(reg, reg.previous);
  return reg;
}

/** @param {string} dir @returns {Registry} */
export function readRegistry(dir) {
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'registry.json'), 'utf8'));
  return checkRules(RegistryDocument.parse(raw));
}

/** Loads and verifies the registry and its active and shadow models. @param {string} dir */
export function loadRegistry(dir) {
  const registry = readRegistry(dir);
  const active = entryOf(registry, registry.active);
  const shadow = entryOf(registry, registry.shadow);
  return {
    registry,
    active: active ? loadVerified(dir, active) : null,
    shadow: shadow ? loadVerified(dir, shadow) : null,
  };
}

/** Rollback: the previous version serves again and the current one becomes previous. Pure. @param {Registry} reg */
export function rollback(reg) {
  if (reg.previous === null) throw new ModelIntegrityError('there is no previous version to roll back to');
  return checkRules({ ...reg, active: reg.previous, previous: reg.active });
}

/** Activation of an APPROVED version; the current one becomes previous. Pure. @param {Registry} reg @param {string} version */
export function activate(reg, version) {
  if (reg.active === version) throw new ModelIntegrityError(`${version} is already active`);
  return checkRules({ ...reg, active: version, previous: reg.active });
}

/** Writes the registry atomically (temp file, then rename). @param {string} dir @param {Registry} reg */
export function writeRegistry(dir, reg) {
  const target = path.join(dir, 'registry.json');
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(checkRules(reg), null, 2)}\n`);
  fs.renameSync(temp, target);
}
