// Named timings measured deep in the code (audit-chain head lock, connection-pool waits) and read by the metrics
// registry, so a leaf module can report a timing without depending on prom-client (task 8, performance).

/** @type {Map<string, Set<(seconds: number) => void>>} */
const listeners = new Map();

/** Records one timing. @param {string} name @param {number} seconds */
export function recordTiming(name, seconds) {
  for (const fn of listeners.get(name) ?? []) fn(seconds);
}

/** Records that something happened, with nothing to time. @param {string} name */
export const recordOccurrence = (name) => recordTiming(name, 0);

/** Subscribes to a timing; returns the unsubscribe function. @param {string} name @param {(seconds: number) => void} fn */
export function onTiming(name, fn) {
  const set = listeners.get(name) ?? new Set();
  set.add(fn);
  listeners.set(name, set);
  return () => set.delete(fn);
}

/** Times an async call under `name`. @template T @param {string} name @param {() => Promise<T>} fn @returns {Promise<T>} */
export async function timed(name, fn) {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    recordTiming(name, (performance.now() - started) / 1000);
  }
}
