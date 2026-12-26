// What to do after a proactive refresh fails (review round 2, finding 3): only 401 means the session is gone. A 429,
// a 503 (the refresh limiter fails closed while Redis is unavailable) or a network error passes, so the tab retries
// with growing delays, or after Retry-After when the server asks for longer, and signs out only when the delays run out.

export const RETRY_DELAYS_MS = Object.freeze([2_000, 10_000, 30_000]);
const MAX_WAIT_MS = 60_000;

/**
 * @param {unknown} err the refresh failure (an ApiError with status, maybe retryAfter in seconds, or a network error)
 * @param {number} attempt failures so far, counting this one from 0
 * @returns {{ signOut: true } | { signOut: false, retryInMs: number }}
 */
export function afterRefreshFailure(err, attempt) {
  const status = err && typeof err === 'object' && 'status' in err ? err.status : null;
  if (status === 401 || attempt >= RETRY_DELAYS_MS.length) return { signOut: true };
  const retryAfter = err && typeof err === 'object' && 'retryAfter' in err ? Number(err.retryAfter) : 0;
  const asked = Number.isFinite(retryAfter) ? retryAfter * 1000 : 0;
  return { signOut: false, retryInMs: Math.min(Math.max(RETRY_DELAYS_MS[attempt], asked), MAX_WAIT_MS) };
}
