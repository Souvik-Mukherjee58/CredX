// FR-IAM-03 tabs refreshing together (SDE-3 hardening, task 2): refresh runs under a cross-tab Web Lock, so a second tab
// waits and then presents the cookie the first tab's refresh set. Without the Web Locks API, or when the lock is not
// granted in time, refresh still runs (the server's grace window covers that race).
import { http, HttpResponse } from 'msw';
import { refresh, REFRESH_LOCK } from '../src/api/client.js';
import { server } from './msw.js';
import * as f from './fixtures.js';

/** A Web Locks stand-in: one exclusive holder at a time, granted in request order. */
function fakeLocks() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  const names = [];
  return {
    names,
    /** @param {string} name @param {{ signal?: AbortSignal }} _opts @param {() => Promise<unknown>} fn */
    request(name, _opts, fn) {
      names.push(name);
      const run = tail.then(() => fn());
      tail = run.catch(() => undefined);
      return run;
    },
    /** Holds the lock as another tab would, until the returned function is called. */
    holdElsewhere() {
      /** @type {() => void} */
      let release = () => undefined;
      const held = new Promise((resolve) => {
        release = () => resolve(undefined);
      });
      tail = tail.then(() => held);
      return release;
    },
  };
}

/** @param {unknown} locks */
const installLocks = (locks) =>
  Object.defineProperty(window.navigator, 'locks', { value: locks, configurable: true });

afterEach(() => {
  Reflect.deleteProperty(window.navigator, 'locks');
});

/** Counts refresh calls answered by the mock API. */
function countRefreshes(status = 200) {
  const calls = { n: 0 };
  server.use(
    http.post(`${f.BASE}/auth/refresh`, () => {
      calls.n += 1;
      return status === 200
        ? HttpResponse.json({ data: f.session() })
        : HttpResponse.json(f.apiError('UNAUTHENTICATED', 'Authentication failed.'), { status });
    }),
  );
  return calls;
}

describe('refresh across tabs', () => {
  it('waits while another tab holds the refresh lock, then refreshes under it', async () => {
    const locks = fakeLocks();
    installLocks(locks);
    const calls = countRefreshes();
    const release = locks.holdElsewhere();
    const pending = refresh();
    await vi.waitFor(() => expect(locks.names).toEqual([REFRESH_LOCK])); // this tab asked for the lock and waits
    expect(calls.n).toBe(0); // the other tab is still refreshing
    release();
    await expect(pending).resolves.toMatchObject({ accessToken: 'test-access-token' });
    expect(calls.n).toBe(1);
    expect(locks.names).toEqual([REFRESH_LOCK]);
  });

  it('refreshes directly when the browser has no Web Locks API', async () => {
    const calls = countRefreshes();
    await refresh();
    expect(calls.n).toBe(1);
  });

  it('falls back to a direct refresh when the lock is not granted in time', async () => {
    installLocks({
      request: () => Promise.reject(new DOMException('lock wait timed out', 'TimeoutError')),
    });
    const calls = countRefreshes();
    await refresh();
    expect(calls.n).toBe(1);
  });

  it('a failed refresh under the lock still rejects with the API error, and the lock is released', async () => {
    const locks = fakeLocks();
    installLocks(locks);
    countRefreshes(401);
    await expect(refresh()).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    const calls = countRefreshes();
    await refresh();
    expect(calls.n).toBe(1);
  });
});
