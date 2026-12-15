// Re-wraps every tenant data key under the current master key (key rotation runbook, docs/operations/runbooks.md).
// Run with the NEW key as FIELD_ENCRYPTION_MASTER_KEY (and _ID) and the retiring key as
// FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY (and _ID). Dry run by default; --execute writes. Usage:
//   node scripts/rotate-master-key.js [--org <organization id>]... [--execute]
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/index.js';
import { createDb } from '../src/platform/db.js';
import { createKeyRing } from '../src/platform/crypto.js';
import { previousKey } from '../src/platform/stores.js';
import { rotateMasterKey } from '../src/modules/organizations/index.js';

/** @param {Awaited<ReturnType<typeof rotateMasterKey>>} r @returns {string[]} */
export function report(r) {
  const verb = r.execute ? 're-wrapped' : 'would re-wrap (dry run)';
  return [
    `${verb} ${r.rewrapped.length} tenant data key(s) to master key ${r.toKeyId}`,
    ...r.rewrapped.map((x) => `  ${x.orgId} (was ${x.fromKeyId})`),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig(process.env);
  const db = createDb(config.DATABASE_URL, 2);
  const keyRing = createKeyRing({
    masterKey: Buffer.from(config.FIELD_ENCRYPTION_MASTER_KEY, 'base64').subarray(0, 32),
    masterKeyId: config.FIELD_ENCRYPTION_MASTER_KEY_ID,
    blindIndexKey: Buffer.from(config.BLIND_INDEX_MASTER_KEY, 'base64'),
    previous: previousKey(config),
  });
  const orgIds = process.argv.flatMap((a, i) => (a === '--org' ? [process.argv[i + 1]] : []));
  rotateMasterKey(db, keyRing, {
    execute: process.argv.includes('--execute'),
    orgIds: orgIds.length > 0 ? orgIds : undefined,
  })
    .then((r) => {
      for (const line of report(r)) process.stdout.write(`${line}\n`);
    })
    .catch((err) => {
      process.stderr.write(`rotation stopped: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    })
    .finally(() => db.destroy());
}
