import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const testEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'info',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? 'postgres://credx_app:app_local_only@localhost:5432/credx_test',
  WORKER_DATABASE_URL:
    process.env.TEST_WORKER_DATABASE_URL ??
    'postgres://credx_worker:worker_local_only@localhost:5432/credx_test',
  MIGRATION_DATABASE_URL:
    process.env.TEST_MIGRATION_DATABASE_URL ??
    'postgres://credx_migrator:migrator_local_only@localhost:5432/credx_test',
  MONGO_URL: process.env.TEST_MONGO_URL ?? 'mongodb://localhost:27017/?directConnection=true',
  MONGO_DB_NAME: process.env.TEST_MONGO_DB_NAME ?? 'credx_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
  JWT_SIGNING_KEY: Buffer.alloc(32, 7).toString('base64'),
  JWT_ISSUER: 'credx-test',
  FIELD_ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 9).toString('base64'),
  FIELD_ENCRYPTION_MASTER_KEY_ID: 'mk-test-1',
  BLIND_INDEX_MASTER_KEY: Buffer.alloc(32, 11).toString('base64'),
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
  COOKIE_SECURE: 'false',
  WEB_BASE_URL: 'http://localhost:5173',
  PASSWORD_HASH_COST: '4',
  AUTH_RATE_LIMIT_PER_MINUTE: '100000',
  REFRESH_RATE_LIMIT_PER_MINUTE: '100000',
  USER_RATE_LIMIT_PER_MINUTE: '100000',
  UPLOAD_RATE_LIMIT_PER_MINUTE: '100000',
};

export default defineConfig({
  test: {
    env: testEnv,
    globals: true,
    coverage: {
      provider: 'v8',
      include: ['apps/api/src/**/*.js', 'packages/contracts/src/**/*.js', 'apps/web/src/**/*.{js,jsx}'],
      exclude: ['apps/api/src/server.js', 'apps/api/src/worker.js', 'apps/web/src/main.jsx'],
      reporter: ['text-summary', 'json-summary', 'text'],
      thresholds: {
        'apps/api/src/**': { lines: 95, branches: 90 },
        'packages/contracts/src/money.js': { lines: 100, functions: 100 },
        'packages/contracts/src/finance.js': { lines: 100, functions: 100 },
        // Web data, hooks and form layers (quality run 1.6).
        'apps/web/src/api/**': { lines: 90 },
        'apps/web/src/hooks/**': { lines: 90 },
        'apps/web/src/forms/**': { lines: 90 },
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: [
            'packages/contracts/tests/**/*.test.js',
            'apps/api/tests/unit/**/*.test.js',
            'scripts/**/*.test.js',
          ],
        },
      },
      {
        extends: true,
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['apps/web/tests/**/*.test.{js,jsx}'],
          setupFiles: ['apps/web/tests/setup.js'],
          env: { VITE_API_BASE_PATH: 'http://localhost/api/v1' },
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: [
            'apps/api/tests/{integration,security,contract,journeys,resilience,multiprocess}/**/*.test.js',
          ],
          globalSetup: ['apps/api/tests/helpers/global-setup.js'],
          testTimeout: 30000,
          hookTimeout: 60000,
          fileParallelism: false,
          pool: 'threads',
        },
      },
    ],
  },
});
