// How a call to the API can fail, and the time limit that makes a missing answer one of those failures.

/** @typedef {{ error?: { code?: string, message?: string, details?: import('@credx/contracts/errors').ErrorDetail[] } } | null} ErrorBody */

export class ApiError extends Error {
  /** @param {number} status @param {ErrorBody} [body] */
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code ?? 'INTERNAL_ERROR';
    this.details = body?.error?.details ?? [];
  }
}

/** Work started under a session that has since ended: its answer must not reach the next one. */
export class SessionEndedError extends Error {
  constructor() {
    super('Your session ended before this request finished.');
    this.name = 'SessionEndedError';
  }
}

/** @typedef {'read' | 'write' | 'keyed write'} Sent a keyed write carries an Idempotency-Key, so it is applied once */

/** @type {Record<Sent, string>} a write without an answer may or may not have been applied */
const WHAT_NEXT = {
  read: 'Check your connection and try again.',
  write: 'Your change may have been saved: check before you send it again.',
  'keyed write': 'Your change may have been saved. Sending it again unchanged is safe.',
};

/** The server did not answer: too slow, or unreachable. */
export class UnansweredError extends Error {
  /** @param {'TIMEOUT' | 'NETWORK'} code @param {Sent} sent */
  constructor(code, sent) {
    const what = code === 'TIMEOUT' ? 'CredX took too long to answer.' : 'CredX could not be reached.';
    super(`${what} ${WHAT_NEXT[sent]}`);
    this.name = 'UnansweredError';
    this.code = code;
  }
}

/** Longer than the longest wait inside the API, so the API's own answer (503, retry later) arrives first. */
export const REQUEST_TIMEOUT_MS = 30_000;
/** For uploads and downloads, which take as long as the connection needs. */
export const TRANSFER_TIMEOUT_MS = 180_000;

/** A signal that aborts when the session ends or after `ms`. @param {AbortSignal} owner @param {number} ms */
export function deadline(owner, ms) {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), ms);
  return {
    signal: AbortSignal.any([owner, late.signal]),
    done: () => clearTimeout(timer),
    /** @param {Sent} sent */
    error: (sent) => new UnansweredError(late.signal.aborted ? 'TIMEOUT' : 'NETWORK', sent),
  };
}
