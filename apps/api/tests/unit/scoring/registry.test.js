// FR-ML-01 / FR-ML-04 / ADR-0019: the registry refuses a model whose bytes do not match the recorded SHA-256,
// serves only APPROVED versions, and rolls back to the previous version. All model files here are copies of the
// SYNTHETIC-data model 1.1.0 in temporary directories.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
  loadRegistry,
  readRegistry,
  rollback,
  activate,
  checkRules,
  writeRegistry,
  ModelIntegrityError,
} from '../../../src/modules/scoring/registry.js';
import { MODEL_DIR, loadModels } from '../../../src/modules/scoring/index.js';

const shipped = JSON.parse(fs.readFileSync(path.join(MODEL_DIR, 'registry.json'), 'utf8'));
const entry110 = shipped.models.find((/** @type {{ version: string }} */ m) => m.version === '1.1.0');

/** A temp model dir holding 1.1.0 and a registry built from `reg`. @param {Record<string, unknown>} reg */
function tempDir(reg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credx-models-'));
  fs.mkdirSync(path.join(dir, 'credx-pd-scorecard'));
  fs.copyFileSync(path.join(MODEL_DIR, entry110.file), path.join(dir, entry110.file));
  fs.writeFileSync(path.join(dir, 'registry.json'), JSON.stringify(reg));
  return dir;
}
const approved = { ...entry110, status: 'APPROVED' };
const base = {
  name: 'credx-pd-scorecard',
  active: '1.1.0',
  previous: null,
  shadow: null,
  models: [approved],
};
const logger = /** @type {import('pino').Logger} */ (
  /** @type {unknown} */ ({ info: () => undefined, error: () => undefined })
);

describe('FR-ML-04 model registry', () => {
  it('the shipped registry serves nothing yet: 1.0.0 is REJECTED and 1.1.0 runs in shadow as a CANDIDATE', () => {
    const { registry, active, shadow } = loadRegistry(MODEL_DIR);
    expect([registry.active, registry.shadow, active, shadow?.version]).toEqual([
      null,
      '1.1.0',
      null,
      '1.1.0',
    ]);
    expect(registry.models.map((m) => [m.version, m.status])).toEqual([
      ['1.0.0', 'REJECTED'],
      ['1.1.0', 'CANDIDATE'],
    ]);
  });

  it('loads an APPROVED active model whose hash matches', () => {
    expect(loadRegistry(tempDir(base)).active?.version).toBe('1.1.0');
  });

  it('refuses a model whose bytes changed by one character (refuse-on-mismatch)', () => {
    const dir = tempDir(base);
    const file = path.join(dir, entry110.file);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"threshold": 0.15', '"threshold": 0.95'));
    expect(() => loadRegistry(dir)).toThrow(ModelIntegrityError);
    expect(() => loadRegistry(dir)).toThrow('model 1.1.0 failed its SHA-256 check; refusing to load it');
    const models = loadModels(dir, logger);
    expect([models.active, models.shadow, models.integrityError]).toEqual([
      null,
      null,
      'model 1.1.0 failed its SHA-256 check; refusing to load it',
    ]);
  });

  it('refuses a model file whose version differs from its registry entry', () => {
    const dir = tempDir({ ...base, active: '9.9.9', models: [{ ...approved, version: '9.9.9' }] });
    expect(() => loadRegistry(dir)).toThrow('model file says 1.1.0, registry says 9.9.9');
  });

  it('only an APPROVED version serves; REJECTED or RETIRED never run in shadow; named versions must be listed', () => {
    expect(() => checkRules({ ...base, models: [entry110] })).toThrow(
      'only an APPROVED version may serve; 1.1.0 is CANDIDATE',
    );
    for (const status of ['REJECTED', 'RETIRED'])
      expect(() =>
        checkRules({ ...base, active: null, shadow: '1.1.0', models: [{ ...entry110, status }] }),
      ).toThrow(`a ${status} version may not run in shadow`);
    expect(() => checkRules({ ...base, previous: '0.0.1' })).toThrow(
      'registry names version 0.0.1, which it does not list',
    );
  });

  it('activate moves the current version to previous; rollback swaps them back', () => {
    const two = { ...base, models: [approved, { ...approved, version: '1.2.0' }] };
    const activated = activate(two, '1.2.0');
    expect([activated.active, activated.previous]).toEqual(['1.2.0', '1.1.0']);
    const rolled = rollback(activated);
    expect([rolled.active, rolled.previous]).toEqual(['1.1.0', '1.2.0']);
    expect(() => activate(two, '1.1.0')).toThrow('1.1.0 is already active');
    expect(() => rollback(base)).toThrow('there is no previous version to roll back to');
  });

  it('writeRegistry writes a checked registry that reads back, and refuses a broken one', () => {
    const dir = tempDir(base);
    const two = { ...base, models: [approved, { ...approved, version: '1.2.0' }] };
    writeRegistry(dir, activate(two, '1.2.0'));
    expect(readRegistry(dir).active).toBe('1.2.0');
    expect(() => writeRegistry(dir, { ...base, models: [entry110] })).toThrow(ModelIntegrityError);
    expect(readRegistry(dir).active).toBe('1.2.0');
  });
});

describe('FR-ML-04 registry CLI (scripts/models.js)', () => {
  it('status, dry-run rollback, executed rollback, and a refused activation', async () => {
    const { run } = await import('../../../scripts/models.js');
    const two = {
      ...base,
      active: '1.2.0',
      previous: '1.1.0',
      models: [approved, { ...approved, version: '1.2.0', file: entry110.file }],
    };
    const dir = tempDir(two);
    expect(run(['status', '--dir', dir])).toEqual(['active 1.2.0, previous 1.1.0, shadow none']);
    expect(run(['rollback', '--dir', dir])).toEqual(['dry run: would set active 1.1.0, previous 1.2.0']);
    expect(readRegistry(dir).active).toBe('1.2.0');
    expect(run(['rollback', '--execute', '--dir', dir])).toEqual([
      'set active 1.1.0, previous 1.2.0; restart the API to serve it',
    ]);
    expect(readRegistry(dir).active).toBe('1.1.0');
    expect(() => run(['activate', '9.9.9', '--dir', dir])).toThrow(ModelIntegrityError);
    expect(run(['other', '--dir', dir])).toEqual(['usage: status | rollback | activate <version>']);
  });
});

describe('G3-F-01 feature version at load', () => {
  it('a model trained on another feature version is refused, even with a matching hash', () => {
    const dir = tempDir(base);
    const file = path.join(dir, entry110.file);
    const text = fs.readFileSync(file, 'utf8').replace('"featureVersion": "1"', '"featureVersion": "2"');
    fs.writeFileSync(file, text);
    const sha256 = createHash('sha256').update(text).digest('hex');
    fs.writeFileSync(
      path.join(dir, 'registry.json'),
      JSON.stringify({ ...base, models: [{ ...approved, sha256 }] }),
    );
    expect(() => loadRegistry(dir)).toThrow('model 1.1.0 uses feature version 2; this API implements 1');
  });
});

describe('G3-F-07 the CLI checks the models before it writes', () => {
  it('activating a version whose file fails its hash is refused and the registry file is unchanged', async () => {
    const { run } = await import('../../../scripts/models.js');
    const bad = { ...approved, version: '1.2.0', sha256: '0'.repeat(64) };
    const dir = tempDir({ ...base, models: [approved, bad] });
    const before = fs.readFileSync(path.join(dir, 'registry.json'), 'utf8');
    expect(() => run(['activate', '1.2.0', '--execute', '--dir', dir])).toThrow(ModelIntegrityError);
    expect(fs.readFileSync(path.join(dir, 'registry.json'), 'utf8')).toBe(before);
  });
});
