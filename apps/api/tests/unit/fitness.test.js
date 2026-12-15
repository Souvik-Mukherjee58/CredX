// Architecture fitness (quality run 3.4, QR1-F-09): module code reaches the database only through repositories.
// Import rules cannot see an injected knex instance, so this scans the source text instead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/modules');
const SQL = /\b(?:tx|db|q|sp|trx)\(\s*['"`]|\.raw\(|\.fn\.now\(/;

/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : e.name.endsWith('.js') ? [full] : [];
  });

describe('NFR-MNT-01 architecture fitness', () => {
  const files = walk(MODULES);

  it('only *.repository.js files build SQL (table calls, raw SQL, now())', () => {
    const offenders = files
      .filter((f) => !f.endsWith('.repository.js'))
      .flatMap((f) =>
        fs
          .readFileSync(f, 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            SQL.test(line) && !/^\s*(\/\/|\*)/.test(line) ? [`${path.relative(MODULES, f)}:${i + 1}`] : [],
          ),
      );
    expect(offenders).toEqual([]);
  });

  it('the scan sees the repositories it allows (guards against a pattern that matches nothing)', () => {
    const repoHits = files.filter(
      (f) => f.endsWith('.repository.js') && SQL.test(fs.readFileSync(f, 'utf8')),
    );
    expect(repoHits.length).toBeGreaterThanOrEqual(7);
  });
});
