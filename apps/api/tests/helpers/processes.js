// Real API and worker processes for the multi-process suite (finish run, task 8): each runs src/server.js or
// src/worker.js with the test environment against the compose stores, so shared state lives only where production
// keeps it (PostgreSQL, Redis, MongoDB), never in one process's memory.
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { pause } from './waits.js';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** A free local TCP port. @returns {Promise<number>} */
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      s.close(() => resolve(port));
    });
  });
}

/** @param {string} script @param {Record<string, string>} env */
function start(script, env) {
  const child = spawn(process.execPath, [script], {
    cwd: API,
    env: { ...process.env, NODE_OPTIONS: '', LOG_LEVEL: 'warn', ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  /** @type {string[]} */
  const errors = [];
  child.stderr?.on('data', (d) => errors.push(String(d)));
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  return {
    child,
    errors,
    exited,
    /** @param {NodeJS.Signals} [signal] */
    kill: (signal = 'SIGKILL') => child.kill(signal),
  };
}

/** An API process on its own port, resolved once it is ready (/readyz 200). @param {Record<string, string>} [env] */
export async function startApi(env = {}) {
  const port = await freePort();
  const proc = start('src/server.js', { ...env, PORT: String(port) });
  const url = `http://127.0.0.1:${port}`;
  for (;;) {
    const ok = await fetch(`${url}/readyz`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) break;
    if (proc.child.exitCode !== null) throw new Error(`API exited: ${proc.errors.join('')}`);
    await pause(100);
  }
  return { ...proc, port, url };
}

/** A worker process (relay, consumer, retention), resolved once it wrote its first heartbeat. @param {Record<string, string>} [env] */
export async function startWorker(env = {}) {
  const heartbeat = path.join(os.tmpdir(), `credx-worker-${randomUUID()}`);
  const proc = start('src/worker.js', { ...env, WORKER_HEARTBEAT_FILE: heartbeat });
  const { existsSync } = await import('node:fs');
  while (!existsSync(heartbeat)) {
    if (proc.child.exitCode !== null) throw new Error(`worker exited: ${proc.errors.join('')}`);
    await pause(100);
  }
  return proc;
}
