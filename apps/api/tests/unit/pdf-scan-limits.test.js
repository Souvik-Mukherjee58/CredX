// PDF scan heap limit (finish run, task 9): --max-old-space-size, on the command line or in NODE_OPTIONS, lifts the
// scan worker's heap limit, so the API refuses to start with it. Child processes run with a hard outer heap cap
// (--max-old-space-size=128 on the child itself) and a kill timeout, so no test can exhaust the machine.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  heapFlagSource,
  assertScanHeapLimit,
  workerHeapLimitMb,
  ScanLimitError,
} from '../../src/modules/documents/pdf-scan.limits.js';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUTER = '--max-old-space-size=128';
/** @param {string[]} args @param {Record<string, string>} [env] */
const child = (args, env = {}) =>
  spawnSync(process.execPath, args, {
    cwd: API,
    env: { ...process.env, NODE_OPTIONS: '', PORT: '0', ...env },
    encoding: 'utf8',
    timeout: 60_000,
    killSignal: 'SIGKILL',
  });

describe('finding the flag', () => {
  it.each([
    [['--max-old-space-size=4096'], '', 'the command line'],
    [['--max_old_space_size=4096'], '', 'the command line'],
    [['--max-old-space-size', '4096'], '', 'the command line'],
    [['--inspect'], '--max-old-space-size=512', 'NODE_OPTIONS'],
    [[], '--enable-source-maps --max_old_space_size=512', 'NODE_OPTIONS'],
    [[], '--enable-source-maps', null],
    [['--max-old-space-sizes=1'], '--max-semi-space-size=16', null],
  ])('execArgv %j with NODE_OPTIONS %j: %s', (execArgv, nodeOptions, where) => {
    expect(heapFlagSource({ execArgv, nodeOptions })).toBe(where);
  });
});

describe('the start-up check', () => {
  it('passes when a scan worker really gets the configured heap', async () => {
    expect(await workerHeapLimitMb(64)).toBeLessThanOrEqual(64 + 32);
    await expect(
      assertScanHeapLimit({ memoryMb: 64, execArgv: [], nodeOptions: '' }),
    ).resolves.toBeUndefined();
  });

  it('refuses the flag with a message naming where it is set', async () => {
    await expect(
      assertScanHeapLimit({ memoryMb: 64, execArgv: [], nodeOptions: '--max-old-space-size=4096' }),
    ).rejects.toThrow(/--max-old-space-size is set on NODE_OPTIONS/);
  });

  it('refuses a measured heap above the limit, whatever flag caused it', async () => {
    const measure = async () => 4096;
    await expect(
      assertScanHeapLimit({ memoryMb: 64, execArgv: [], nodeOptions: '', measure }),
    ).rejects.toBeInstanceOf(ScanLimitError);
  });
});

describe('in a child process with a hard outer limit', () => {
  it('the flag really lifts the scan heap limit; without it the worker is stopped at 16 MB', () => {
    const fixture = 'tests/fixtures/workers/scan-under-flag.js';
    const capped = child([fixture]);
    expect(JSON.parse(capped.stdout)).toMatchObject({ refused: 'too complex' });
    const lifted = child([OUTER, fixture]);
    expect(JSON.parse(lifted.stdout)).toMatchObject({ escaped: true });
  }, 120_000);

  it.each([
    ['on the command line', [OUTER, 'src/server.js'], {}],
    ['in NODE_OPTIONS', ['src/server.js'], { NODE_OPTIONS: OUTER }],
  ])(
    'the API refuses to start with the flag %s',
    (_where, args, env) => {
      const res = child(args, env);
      expect(res.status).toBe(1);
      expect(`${res.stdout}${res.stderr}`).toMatch(
        /--max-old-space-size is set on .*overrides the PDF scan worker heap limit/,
      );
    },
    60_000,
  );
});
