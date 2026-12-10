// Runs knex migrations as the migration role (MIGRATION_DATABASE_URL). Usage: node scripts/migrate.js [latest|rollback]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from '../src/platform/db.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

/** @param {string} url @param {'latest' | 'rollback'} [command] */
export async function migrate(url, command = 'latest') {
  const db = createDb(url, 1);
  try {
    const config = { directory: dir, loadExtensions: ['.js'] };
    const [, log] =
      command === 'rollback' ? await db.migrate.rollback(config, true) : await db.migrate.latest(config);
    return log;
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    console.error('MIGRATION_DATABASE_URL is required');
    process.exit(1);
  }
  const command = process.argv[2] === 'rollback' ? 'rollback' : 'latest';
  migrate(url, command)
    .then((log) => console.log(`migrations ${command}: ${log.length ? log.join(', ') : 'none'}`))
    .catch((err) => {
      console.error(`migration failed: ${err.message}`);
      process.exit(1);
    });
}
