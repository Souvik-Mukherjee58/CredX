import js from '@eslint/js';
import globals from 'globals';

/** Money must never pass through floating-point helpers (ADR-0003, NFR-FIN-01). */
const moneyRestrictions = {
  'no-restricted-globals': [
    'error',
    { name: 'parseFloat', message: 'Money and rates use BigInt helpers (ADR-0003).' },
  ],
  'no-restricted-properties': [
    'error',
    { property: 'toFixed', message: 'Use packages/contracts money and rate helpers (ADR-0003).' },
    { object: 'Math', property: 'round', message: 'Use roundHalfEven from packages/contracts (ADR-0003).' },
  ],
};

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/coverage/**',
      '**/dist/**',
      'docs/**',
      'intelligence/**',
      '.stryker-tmp/**',
      'reports/**',
      '**/test-results/**',
      '**/playwright-report/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      complexity: ['error', 10],
      'max-lines': ['error', { max: 400, skipBlankLines: false, skipComments: false }],
      'max-params': ['error', 4],
      'max-depth': ['error', 4],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'always'],
      'no-console': 'off',
    },
  },
  { files: ['packages/**/*.js', 'apps/api/**/*.js'], rules: moneyRestrictions },
  {
    // Production source: 250-line files and no console (use the pino logger) (quality run 1.3).
    files: ['apps/*/src/**/*.{js,jsx}', 'packages/*/src/**/*.js'],
    rules: {
      'max-lines': ['error', { max: 250, skipBlankLines: false, skipComments: false }],
      'no-console': 'error',
    },
  },
  {
    files: ['**/tests/**/*.{js,jsx}', '**/*.test.{js,jsx}', 'apps/web/e2e/**/*.js'],
    languageOptions: { globals: { ...globals.vitest } },
  },
  {
    // k6 scripts run in the k6 runtime, which provides these globals.
    files: ['load-tests/**/*.js'],
    languageOptions: { globals: { __ENV: 'readonly', open: 'readonly' } },
  },
  {
    files: ['apps/web/**/*.{js,jsx}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }] },
  },
];
