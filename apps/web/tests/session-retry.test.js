// Review round 2, finding 3: a proactive refresh that fails for a passing reason (429, 503, a network error) is retried
// with backoff, honouring Retry-After; only 401 (the session is gone) signs the tab out.
import { afterRefreshFailure, RETRY_DELAYS_MS } from '../src/lib/session-retry.js';
import { ApiError } from '../src/api/client.js';

const err = (status, retryAfter) => Object.assign(new ApiError(status, null), { retryAfter });

describe('after a failed proactive refresh', () => {
  it('401 signs out at once', () => {
    expect(afterRefreshFailure(err(401), 0)).toEqual({ signOut: true });
  });

  it('429, 503 and network errors retry with growing delays, then sign out when the delays run out', () => {
    expect(afterRefreshFailure(err(503), 0)).toEqual({ signOut: false, retryInMs: RETRY_DELAYS_MS[0] });
    expect(afterRefreshFailure(err(429), 1)).toEqual({ signOut: false, retryInMs: RETRY_DELAYS_MS[1] });
    expect(afterRefreshFailure(new TypeError('Failed to fetch'), 2)).toEqual({
      signOut: false,
      retryInMs: RETRY_DELAYS_MS[2],
    });
    expect(afterRefreshFailure(err(503), RETRY_DELAYS_MS.length)).toEqual({ signOut: true });
  });

  it('a Retry-After longer than the backoff is honoured, capped at one minute', () => {
    expect(afterRefreshFailure(err(429, 20), 0)).toEqual({ signOut: false, retryInMs: 20_000 });
    expect(afterRefreshFailure(err(429, 600), 0)).toEqual({ signOut: false, retryInMs: 60_000 });
  });
});
