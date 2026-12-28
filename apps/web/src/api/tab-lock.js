// The tabs of one browser share the refresh cookie, so the calls that replace or clear it run one at a time across all
// of them.

/** The Web Lock they take. */
export const REFRESH_LOCK = 'credx-session-refresh';
/** How long a tab waits for another tab before it goes on anyway. */
const LOCK_WAIT_MS = 10_000;

/**
 * Runs `fn` while holding the lock, so a second tab refreshes only after the first one's response has set the new cookie,
 * and presents that cookie; and a login is never undone by the late answer of another tab's refresh. Safe fallback:
 * without the Web Locks API, or when the lock is not granted within LOCK_WAIT_MS (a stuck tab), `fn` runs directly; the
 * server's grace window covers that race.
 * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
 */
export async function withTabLock(fn) {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request !== 'function') return fn();
  const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(LOCK_WAIT_MS) : undefined;
  let granted = false;
  try {
    return await locks.request(REFRESH_LOCK, { signal }, () => {
      granted = true;
      return fn();
    });
  } catch (err) {
    if (granted) throw err; // the call itself failed
    return fn();
  }
}
