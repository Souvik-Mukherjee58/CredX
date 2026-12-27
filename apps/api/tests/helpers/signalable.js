// A real API or worker process that can be sent a real SIGTERM, with its log lines. Windows ends a process on any
// signal without telling it, so there the same source runs in the project's Linux image.
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { until } from './waits.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const IMAGE = 'credx-api:local';
const NATIVE = process.platform !== 'win32';
/** The variables the process needs; the rest of this machine's environment stays out of the container. */
const PASSED =
  /^(NODE_ENV|LOG_LEVEL|.*DATABASE_URL|MONGO_|REDIS_URL|JWT_|FIELD_|BLIND_|CORS_|COOKIE_|WEB_|PASSWORD_|.*_RATE_LIMIT|.*DB_|SHUTDOWN_|PORT$)/;

/** @param {Record<string, string>} env */
function containerArgs(name, script, env) {
  const vars = Object.entries({ ...process.env, ...env })
    .filter(([key, value]) => PASSED.test(key) && value !== undefined)
    .flatMap(([key, value]) => [
      '-e',
      `${key}=${String(value).replace(/localhost(?=:\d)|127\.0\.0\.1(?=:\d)/g, 'host.docker.internal')}`,
    ]);
  const mounts = [
    ['apps/api/src', '/app/apps/api/src'],
    ['packages/contracts/src', '/app/packages/contracts/src'],
  ].flatMap(([from, to]) => ['-v', `${path.join(ROOT, from)}:${to}:ro`]);
  const port = env.PORT ? ['-p', `127.0.0.1:${env.PORT}:${env.PORT}`] : [];
  const host = ['--add-host', 'host.docker.internal:host-gateway'];
  return ['run', '--rm', '--name', name, ...host, ...port, ...mounts, ...vars, IMAGE, 'node', script];
}

/**
 * @param {string} script such as src/server.js @param {Record<string, string>} env
 * @param {{ native?: boolean }} [opts] `native` for a test that sends no signal
 */
export function startSignalable(script, env, { native = NATIVE } = {}) {
  const name = `credx-test-${randomUUID()}`;
  const child = native
    ? spawn(process.execPath, [script], {
        cwd: path.join(ROOT, 'apps/api'),
        env: { ...process.env, NODE_OPTIONS: '', ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : spawn('docker', containerArgs(name, script, env), { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', (d) => (output += String(d)));
  /** @type {Promise<number | null>} */
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  return {
    exited,
    output: () => output,
    /** Resolves once a log line with this text is out; fails when the process ends first. @param {string} text */
    logged: (text) =>
      until(() => {
        if (output.includes(text)) return true;
        if (child.exitCode !== null) throw new Error(`ended without "${text}": ${output}`);
        return false;
      }),
    /** @param {'SIGTERM' | 'SIGKILL'} [signal] */
    signal(signal = 'SIGTERM') {
      if (native) child.kill(signal);
      else execFileSync('docker', ['kill', '-s', signal, name], { stdio: 'ignore' });
    },
    /** Ends it whatever state it is in. */
    async destroy() {
      if (child.exitCode === null) {
        try {
          this.signal('SIGKILL');
        } catch {
          // It ended by itself between the check and the signal.
        }
      }
      await exited;
    },
  };
}
