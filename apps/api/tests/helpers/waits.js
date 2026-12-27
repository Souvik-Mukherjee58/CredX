// Waiting on an event, never on a clock: a slow CI machine then only waits longer, and a test
// still proves what it claims. Every wait here is bounded by the test's own timeout, not by a fixed limit of its own.

/** One turn of the timer queue (a minimum delay, never a deadline). @param {number} [ms] */
export const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `check` until it holds. @param {() => boolean | Promise<boolean>} check */
export async function until(check) {
  while (!(await check())) await pause();
}

/**
 * Resolves once some session waits for a PostgreSQL lock of one of `types` (pg_locks is readable by every role,
 * unlike another role's query text), or `sessions` of them do. Integration files run one at a time, so the waiter is the session under test.
 * @param {import('knex').Knex} admin @param {string[]} types such as ['advisory'] or ['transactionid', 'tuple']
 * @param {number} [sessions]
 */
export function lockWaiter(admin, types, sessions = 1) {
  return until(async () => {
    const { rows } = await admin.raw(
      `SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a USING (pid)
       WHERE a.datname = current_database() AND NOT l.granted AND l.locktype = ANY(?)`,
      [types],
    );
    return rows[0].n >= sessions;
  });
}

/** A promise with its resolve function outside, for "wait until the other side got here". */
export function signal() {
  /** @type {() => void} */
  let fire = () => undefined;
  const fired = new Promise((resolve) => {
    fire = () => resolve(undefined);
  });
  return { fire, fired };
}
