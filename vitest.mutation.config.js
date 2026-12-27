// Vitest config used by Stryker: the fast unit suites that cover the mutated modules.
import { defineConfig } from 'vitest/config';
import suite from './vitest.config.js';

export default defineConfig({
  test: {
    env: suite.test?.env,
    globals: true,
    include: ['packages/contracts/tests/**/*.test.js', 'apps/api/tests/unit/**/*.test.js'],
    // No mutated module is behind the PDF check, and its tests take seven times as long as all the others together:
    // a mutant that no single test covers would run them for nothing. The unit project runs them.
    exclude: ['apps/api/tests/unit/pdf-scan-*.test.js'],
  },
});
