// Runs the k6 load test (load-tests/credx.js) in the pinned grafana/k6 image on the compose network, against the
// running stack (npm run stack:up first). Usage: node scripts/quality/load.js smoke|strict|capacity (capacity reads RATE,
// DURATION and USERS from the environment)
// The k6 end-of-test summary is written to reports/load/<mode>-summary.json without k6's `setup_data` (it holds the
// synthetic users' access tokens, which must never be stored: hard rule on tokens, incident of 2026-12-15 in
// docs/evidence/phase-2/load/README.md). The exit code is k6's (non-zero when a threshold fails).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// grafana/k6 2.4.0, published 2026-11-12 (newest release before the 14-day cut-off of the quality run).
export const K6_IMAGE =
  'grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276';
const NETWORK = 'credx_default';

/** Removes setup data (tokens) from a k6 summary export in place. @param {string} file */
export function scrubSummary(file) {
  if (!fs.existsSync(file)) return;
  const summary = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete summary.setup_data;
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
}

function main() {
  const mode = ['strict', 'capacity'].includes(process.argv[2]) ? process.argv[2] : 'smoke';
  const capacityEnv =
    mode === 'capacity'
      ? ['RATE', 'DURATION', 'USERS'].flatMap((k) => (process.env[k] ? ['-e', `${k}=${process.env[k]}`] : []))
      : [];
  const root = path.resolve(import.meta.dirname, '..', '..');
  const out = path.join(root, 'reports', 'load');
  fs.mkdirSync(out, { recursive: true });
  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      // Run as the caller's user where there is one (Linux CI), so k6 can write the summary into the mounted folder.
      ...(process.getuid && process.getgid ? ['--user', `${process.getuid()}:${process.getgid()}`] : []),
      '--network',
      NETWORK,
      '-v',
      `${path.join(root, 'load-tests')}:/scripts:ro`,
      '-v',
      `${out}:/out`,
      '-e',
      `MODE=${mode}`,
      ...capacityEnv,
      K6_IMAGE,
      'run',
      '--quiet',
      '--summary-export',
      `/out/${mode}-summary.json`,
      '/scripts/credx.js',
    ],
    { stdio: 'inherit' },
  );
  scrubSummary(path.join(out, `${mode}-summary.json`));
  process.exit(result.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
