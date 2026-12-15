// Replays dead-lettered outbox events of ONE organization back into the outbox (quality run 2.3, ADR-0020).
// Dry run by default: lists what would be replayed. Usage:
//   DATABASE_URL=... node scripts/outbox-replay.js --org <organization id> [--execute]
import { fileURLToPath } from 'node:url';
import { createDb } from '../src/platform/db.js';
import { replayDeadLetters } from '../src/platform/outbox.js';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--org');
  const orgId = i > -1 ? process.argv[i + 1] : undefined;
  const execute = process.argv.includes('--execute');
  const url = process.env.DATABASE_URL;
  if (!orgId || !url) {
    process.stderr.write('usage: DATABASE_URL=... node scripts/outbox-replay.js --org <id> [--execute]\n');
    process.exit(2);
  }
  const db = createDb(url, 2);
  replayDeadLetters(db, orgId, { execute })
    .then((r) => {
      process.stdout.write(
        `${execute ? 'replayed' : 'would replay (dry run)'} ${r.ids.length} event(s) for ${orgId}\n`,
      );
      for (const id of r.ids) process.stdout.write(`  ${id}\n`);
    })
    .finally(() => db.destroy());
}
