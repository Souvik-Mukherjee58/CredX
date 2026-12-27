// Vitest config used by Stryker: the fast unit suites that cover the mutated modules.
import { defineConfig } from 'vitest/config';
import suite from './vitest.config.js';

export default defineConfig({
  test: {
    env: suite.test?.env,
    globals: true,
    include: ['packages/contracts/tests/**/*.test.js', 'apps/api/tests/unit/**/*.test.js'],
  },
});
