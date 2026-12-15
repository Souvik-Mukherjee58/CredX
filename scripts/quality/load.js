// Runs the k6 load test (load-tests/credx.js) in the pinned grafana/k6 image on the compose network, against the
// running stack (npm run stack:up first). Usage: node scripts/quality/load.js smoke|strict
// The k6 end-of-test summary is written to reports/load/<mode>-summary.json; the exit code is k6's (non-zero when a
// threshold fails).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// grafana/k6 2.4.0, published 2026-11-12 (newest release before the 14-day cut-off of the quality run).
export const K6_IMAGE =
  'grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276';
const NETWORK = 'credx_default';

const mode = process.argv[2] === 'strict' ? 'strict' : 'smoke';
const root = path.resolve(import.meta.dirname, '..', '..');
const out = path.join(root, 'reports', 'load');
fs.mkdirSync(out, { recursive: true });

const result = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '--network',
    NETWORK,
    '-v',
    `${path.join(root, 'load-tests')}:/scripts:ro`,
    '-v',
    `${out}:/out`,
    '-e',
    `MODE=${mode}`,
    K6_IMAGE,
    'run',
    '--quiet',
    '--summary-export',
    `/out/${mode}-summary.json`,
    '/scripts/credx.js',
  ],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
