// Migrates the test database once before the integration project.
import { migrate } from '../../scripts/migrate.js';

export default async function setup() {
  const url =
    process.env.TEST_MIGRATION_DATABASE_URL ??
    'postgres://credx_migrator:migrator_local_only@localhost:5432/credx_test';
  if (!url) throw new Error('MIGRATION_DATABASE_URL is required for integration tests');
  await migrate(url);
}
