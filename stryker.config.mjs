// Mutation testing (quality run 2.10) of the pure money, permission (policy) and state-machine code, and the pure
// rules of idempotency, concurrency and the outbox (their I/O paths are covered by the integration suites). The break threshold
// is set from the measured score in docs/evidence/phase-2/mutation/ and is only ever raised.
// Run: npm run test:mutation
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.mutation.config.js', related: false },
  disableTypeChecks: false,
  mutate: [
    'packages/contracts/src/money.js',
    'packages/contracts/src/finance.js',
    'packages/contracts/src/permissions.js',
    'apps/api/src/modules/loan-applications/state-machine.js',
    'apps/api/src/modules/loan-applications/model.js',
    'apps/api/src/modules/documents/document-status.js',
    'apps/api/src/modules/scoring/scorer.js',
    'apps/api/src/modules/scoring/drift.js',
    'apps/api/src/modules/scoring/records.js',
    'apps/api/src/modules/underwriting/underwriting.model.js',
    'apps/api/src/platform/canonical-json.js',
    'apps/api/src/platform/concurrency.js',
    'apps/api/src/platform/idempotency.js:11-25',
    'apps/api/src/platform/outbox.js:13-15',
    'apps/api/src/platform/outbox.js:47-64',
  ],
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  reporters: ['clear-text', 'progress', 'json'],
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  coverageAnalysis: 'perTest',
  concurrency: 4,
  // Measured 97.01 % on 2026-12-15 (docs/evidence/phase-2/mutation/); every surviving mutant there is equivalent.
  thresholds: { high: 97, low: 95, break: 95 },
};
