// Architecture fitness (NFR-MNT-01, NFR-SEC-01): rules that a review could miss, checked on every
// run. (1) Repository functions take the tenant id as their second parameter (orgId-first rule, multi-tenancy.md),
// unless they insert a row that carries organization_id, or are platform-wide by design and listed below with the
// reason. (2) Migrations are expand-only: no up() drops or renames a table or column, or changes a column type.
import fs from 'node:fs';
import path from 'node:path';

const API = path.resolve(import.meta.dirname, '..', '..');
const MODULES = path.join(API, 'src', 'modules');
const MIGRATIONS = path.join(API, 'migrations');

/** Platform-wide repository functions: no tenant exists yet, or the work spans tenants on purpose. */
const PLATFORM_WIDE = {
  'audit.repository.js advanceHead': 'chain key is the tenant id, or the platform chain',
  'audit.repository.js appendEvent': 'chain key is the tenant id, or the platform chain',
  'audit.repository.js head': 'chain key is the tenant id, or the platform chain',
  'audit.repository.js chain': 'chain key is the tenant id, or the platform chain',
  'identity.repository.js findUserByEmail': 'login and registration, before a tenant is known',
  'identity.repository.js lockUser': 'users are global; memberships carry the tenant',
  'identity.repository.js findUserById': 'users are global; memberships carry the tenant',
  'identity.repository.js findSystemRole': 'system roles are global',
  'identity.repository.js rolePermissions': 'system roles are global',
  'identity.repository.js activeMemberships': 'login lists the tenants of a user (platform function)',
  'identity.repository.js refreshTokenTenant': 'refresh presents only the token hash (platform function)',
  'identity.repository.js invitationTenant': 'acceptance presents only the token hash (platform function)',
  'identity.repository.js revokeFamily': 'session family id from the verified refresh token',
  'identity.repository.js revokeUserSessions':
    'logout-all revokes every session of the user (platform function)',
  'identity.repository.js revokeOtherSessions':
    'a password change ends the other sessions of the user everywhere (platform function)',
  'identity.repository.js lockUserSessions': 'advisory lock on the verified user of a session operation',
  'identity.repository.js updateUser': 'users are global',
  'password-reset.repository.js findResetToken': 'reset links belong to a user, and users are global',
  'password-reset.repository.js markResetTokenUsed': 'reset links belong to a user, and users are global',
  'password-reset.repository.js revokeOpenResetToken': 'reset links belong to a user, and users are global',
  'organizations.repository.js wrappedWithOtherKey': 'master-key rotation spans tenants (platform function)',
  'scoring.repository.js recentBinsAllTenants':
    'aggregate drift gauge, no tenant in its labels (platform function)',
};
const EXPORT = /export (?:async )?(?:function (\w+)\(([^)]*)\)|const (\w+) = (?:async )?\(([^)]*)\))/g;

const repositories = fs
  .readdirSync(MODULES, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.repository.js'))
  .map((f) => ({ name: path.basename(f), text: fs.readFileSync(path.join(MODULES, f), 'utf8') }));

describe('NFR-SEC-01 orgId-first repositories', () => {
  it('every exported repository function takes orgId second, inserts a row, or is listed as platform-wide', () => {
    /** @type {string[]} */
    const problems = [];
    let checked = 0;
    for (const repo of repositories)
      for (const m of repo.text.matchAll(EXPORT)) {
        const fn = m[1] ?? m[3];
        const second = (m[2] ?? m[4]).split(',')[1]?.trim();
        checked += 1;
        if (second === 'orgId' || second === 'row') continue;
        if (!(`${repo.name} ${fn}` in PLATFORM_WIDE)) problems.push(`${repo.name} ${fn}(…, ${second})`);
      }
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(70);
  });

  it('every platform-wide entry still exists (the list cannot go stale)', () => {
    const exported = new Set(
      repositories.flatMap((r) => [...r.text.matchAll(EXPORT)].map((m) => `${r.name} ${m[1] ?? m[3]}`)),
    );
    expect(Object.keys(PLATFORM_WIDE).filter((k) => !exported.has(k))).toEqual([]);
  });

  it('inserted rows name their tenant: every insert call into a tenant table passes organization_id', () => {
    /** Inserts into tables without a tenant column. */
    const GLOBAL_INSERTS = {
      'auth.service.js insertUser': 'users are global; the membership carries the tenant',
      'organizations.service.js insert': 'the tenant row itself',
    };
    const files = fs
      .readdirSync(MODULES, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(service|transitions)\.js$/.test(f));
    let checked = 0;
    /** @type {string[]} */
    const problems = [];
    for (const f of files) {
      const text = fs.readFileSync(path.join(MODULES, f), 'utf8');
      // A call that spreads a local `row` passes when that row literal names organization_id (the audit append).
      const rowLiteral = /const row = \{[^}]*organization_id\s*:/.test(text);
      for (const c of text.matchAll(/repo\.(insert\w*)\(\s*\w+,\s*(orgId,\s*)?\{([\s\S]*?)\n\s*\}\)/g)) {
        checked += 1;
        if (`${path.basename(f)} ${c[1]}` in GLOBAL_INSERTS) continue;
        const body = c[3];
        const ok =
          Boolean(c[2]) || /organization_id\s*:/.test(body) || (body.includes('...row') && rowLiteral);
        if (!ok) problems.push(`${path.basename(f)} ${c[1]}`);
      }
    }
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(8);
  });
});

describe('NFR-MNT-01 expand-only migrations', () => {
  const DESTRUCTIVE =
    /\bDROP\s+(TABLE|COLUMN)\b|\bRENAME\s+(COLUMN|TO)\b|\bALTER\s+COLUMN\s+\w+\s+(SET\s+DATA\s+)?TYPE\b|\.dropColumn\(|\.dropTable\(|\.renameColumn\(/i;

  it('no up() drops or renames a table or column or changes a column type', () => {
    const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.js'));
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) {
      const text = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
      const up = text.split(/export async function down/)[0];
      expect({ file: f, destructive: DESTRUCTIVE.test(up) }).toEqual({ file: f, destructive: false });
    }
  });

  it('the pattern catches destructive DDL (guards against a pattern that matches nothing)', () => {
    for (const ddl of [
      'DROP TABLE x',
      'alter table t drop column c',
      'ALTER COLUMN a TYPE int',
      "t.dropColumn('a')",
      'RENAME COLUMN a TO b',
    ])
      expect(DESTRUCTIVE.test(ddl)).toBe(true);
    expect(DESTRUCTIVE.test('CREATE TABLE credit_scores (id UUID)')).toBe(false);
  });
});
