// Verifies the audit hash chain of every organization, or of one (FR-AUD-02, quality run 2.5).
// Usage: DATABASE_URL=... node scripts/verify-audit.js [--org <organization id>]
// Prints one line per organization (and one for the platform chain when all are checked) and exits 1 if any chain is
// broken. A chain is broken when an event was changed, removed from the middle, or removed from the end (the walk must
// end at the chain head's sequence number and hash).
import { fileURLToPath } from 'node:url';
import { createDb, inOrgTx } from '../src/platform/db.js';
import { verifyChain, verifyPlatformChain } from '../src/modules/audit/index.js';

/**
 * @param {import('knex').Knex} db @param {string | null} only
 * @returns {Promise<{ orgId: string, valid: boolean, checked: number, brokenAtSeq: string | null }[]>}
 */
export async function verifyAll(db, only) {
  /** @type {{ id: string }[]} */
  const orgs = only ? [{ id: only }] : (await db.raw('SELECT id FROM credx_organization_ids() AS id')).rows;
  const results = [];
  for (const { id } of orgs)
    results.push({ orgId: id, ...(await inOrgTx(db, id, (tx) => verifyChain(tx, id))) });
  if (!only) results.push({ orgId: 'platform', ...(await db.transaction((tx) => verifyPlatformChain(tx))) });
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--org');
  const only = i > -1 ? process.argv[i + 1] : null;
  const url = process.env.DATABASE_URL;
  if (!url) {
    process.stderr.write('DATABASE_URL is required\n');
    process.exit(2);
  }
  const db = createDb(url, 2);
  verifyAll(db, only)
    .then((results) => {
      for (const r of results)
        process.stdout.write(
          `${r.orgId} ${r.valid ? 'OK' : `BROKEN at seq ${r.brokenAtSeq}`} (${r.checked} events checked)\n`,
        );
      process.exitCode = results.every((r) => r.valid) ? 0 : 1;
    })
    .finally(() => db.destroy());
}
