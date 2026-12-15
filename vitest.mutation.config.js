// Vitest config used by Stryker (quality run 2.10): the fast unit suites that cover the mutated modules.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['packages/contracts/tests/**/*.test.js', 'apps/api/tests/unit/**/*.test.js'],
  },
});
