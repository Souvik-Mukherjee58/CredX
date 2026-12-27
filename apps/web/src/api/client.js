// API client. The access token lives in this module only: never localStorage, sessionStorage or IndexedDB
// (NFR-SEC-06). Refresh uses the httpOnly cookie plus the X-CSRF header.
import { tellOtherTabs } from '../lib/session-broadcast.js';

/** @typedef {'expired' | 'logout' | 'logout-unconfirmed'} EndReason */

const BASE = import.meta.env.VITE_API_BASE_PATH ?? '/api/v1';
let accessToken = null;
/** @type {((session: unknown, reason: EndReason) => void) | null} */
let onSession = null;
/** Whose session this tab holds; null when signed out. @type {string | null} */
let identity = null;
/** Aborted, and replaced, when the session ends or passes to another user or organization. */
let current = new AbortController();

export class ApiError extends Error {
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

/** The server did not answer: too slow, or unreachable. A write that was sent once may or may not have been applied. */
export class UnansweredError extends Error {
  /** @param {'TIMEOUT' | 'NETWORK'} code @param {boolean} mayBeSaved */
  constructor(code, mayBeSaved) {
    const what = code === 'TIMEOUT' ? 'CredX took too long to answer.' : 'CredX could not be reached.';
    const next = mayBeSaved
      ? 'Your change may have been saved: check before you send it again.'
      : 'Check your connection and try again.';
    super(`${what} ${next}`);
    this.name = 'UnansweredError';
    this.code = code;
  }
}

/** Longer than the longest wait inside the API, so the API's own answer (503, retry later) arrives first. */
export const REQUEST_TIMEOUT_MS = 30_000;
/** For uploads and downloads, which take as long as the connection needs. */
export const TRANSFER_TIMEOUT_MS = 180_000;

/** A signal that aborts when the session ends or after `ms`. @param {AbortSignal} owner @param {number} ms */
function deadline(owner, ms) {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), ms);
  return {
    signal: AbortSignal.any([owner, late.signal]),
    done: () => clearTimeout(timer),
    /** @param {boolean} mayBeSaved */
    error: (mayBeSaved) => new UnansweredError(late.signal.aborted ? 'TIMEOUT' : 'NETWORK', mayBeSaved),
  };
}

/** @param {AbortSignal} owner the signal of the session the work began under */
function assertStillCurrent(owner) {
  if (owner.aborted) throw new SessionEndedError();
}

export function setSessionListener(fn) {
  onSession = fn;
}

/** The user and organization a session belongs to; a token refresh keeps it. */
export const identityOf = (session) => (session ? `${session.user.id}:${session.organization.id}` : null);

/** @param {unknown} session null ends it @param {EndReason} [reason] why it ended */
export function setSession(session, reason = 'expired') {
  const next = identityOf(session);
  if (next === null || next !== identity) {
    current.abort();
    current = new AbortController();
    refreshing = null;
  }
  identity = next;
  accessToken = session?.accessToken ?? null;
  onSession?.(session, reason);
}

/** Starts the session that a login, registration or invitation returned. */
export function startSession(session) {
  setSession(session);
  tellOtherTabs('login');
}

/** Web Lock that serializes refresh across the tabs of one browser (they share the refresh cookie). */
export const REFRESH_LOCK = 'credx-session-refresh';
/** How long a tab waits for another tab's refresh before refreshing anyway. */
const LOCK_WAIT_MS = 10_000;

/** @param {AbortSignal} owner */
async function refreshRequest(owner) {
  assertStillCurrent(owner);
  const limit = deadline(owner, REQUEST_TIMEOUT_MS);
  const r = await fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF': '1' },
    signal: limit.signal,
  }).catch(() => {
    assertStillCurrent(owner);
    throw limit.error(false);
  });
  const body = await r.json().catch(() => null);
  limit.done();
  assertStillCurrent(owner);
  if (r.status === 401 && identity) setSession(null);
  if (!r.ok)
    throw Object.assign(new ApiError(r.status, body), {
      retryAfter: r.headers.get('retry-after') ?? undefined,
    });
  setSession(body.data);
  return body.data;
}

/**
 * Runs `fn` while holding the cross-tab refresh lock, so a second tab refreshes only after the first one's response has
 * set the new cookie, and presents that cookie. Safe fallback: without the Web Locks API, or when the lock is not granted
 * within LOCK_WAIT_MS (a stuck tab), `fn` runs directly; the server's grace window covers that race.
 * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
 */
async function withTabLock(fn) {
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
    if (granted) throw err; // the refresh itself failed
    return fn();
  }
}

let refreshing = null;
/** One refresh per tab at a time, and one per browser at a time across tabs. */
export async function refresh() {
  if (refreshing) return refreshing;
  const owner = current.signal;
  const mine = withTabLock(() => refreshRequest(owner)).finally(() => {
    if (refreshing === mine) refreshing = null;
  });
  refreshing = mine;
  return mine;
}

function headersFor(path, opts) {
  const headers = {};
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.ifMatch !== undefined) headers['If-Match'] = `"${opts.ifMatch}"`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (path.startsWith('/auth/logout')) headers['X-CSRF'] = '1';
  return headers;
}

const bodyFor = (opts) => opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);

/**
 * One API call. A request the API accepts an Idempotency-Key for (`idempotent`) gets one key for its whole life: the
 * retry after a silent refresh, and one retry after a network failure, send the same key, so the server applies it
 * at most once (task 9).
 * @param {string} path
 * @param {{ method?: string, body?: unknown, ifMatch?: number, form?: FormData, raw?: boolean, idempotent?: boolean,
 *   idempotencyKey?: string }} [opts]
 */
export async function api(path, opts = {}, retried = false) {
  opts = withKey(opts);
  const owner = current.signal;
  const limit = deadline(owner, limitFor(opts));
  const res = await send(path, opts, retried, limit);
  assertStillCurrent(owner);
  if (res === RETRY) return api(path, opts, true);
  if (opts.raw && res.ok) return res;
  const body = await readBody(res, () => limit.error(isWrite(opts)));
  limit.done();
  assertStillCurrent(owner);
  if (!retried && isExpired(res, body)) {
    await refresh();
    assertStillCurrent(owner);
    return api(path, opts, true);
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body;
}

const RETRY = Symbol('retry');

const isWrite = (opts) => (opts.method ?? 'GET') !== 'GET';
const limitFor = (opts) => (opts.form || opts.raw ? TRANSFER_TIMEOUT_MS : REQUEST_TIMEOUT_MS);

/** An idempotent request gets its key once, before the first attempt. */
const withKey = (opts) =>
  opts.idempotent && !opts.idempotencyKey ? { ...opts, idempotencyKey: crypto.randomUUID() } : opts;

/** The fetch; an idempotent request that gets no answer asks for one retry (with the same key). */
async function send(path, opts, retried, limit) {
  try {
    return await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers: headersFor(path, opts),
      credentials: 'include',
      body: bodyFor(opts),
      signal: limit.signal,
    });
  } catch {
    limit.done();
    if (opts.idempotent && !retried) return RETRY;
    throw limit.error(isWrite(opts) && !opts.idempotent);
  }
}

/** The JSON body. A success whose body is cut off is a failure; an error without one keeps its status. */
async function readBody(res, cutOff) {
  if (res.status === 204) return null;
  return res.json().catch(() => {
    if (res.ok) throw cutOff();
    return null;
  });
}
const isExpired = (res, body) => res.status === 401 && body?.error?.code === 'TOKEN_EXPIRED';

/**
 * Always signs out here and in the other tabs. When the server did not confirm it, the reason says so, because the
 * refresh cookie may still open the session. A 401 means the server had already ended it.
 */
export async function logout() {
  /** @type {EndReason} */
  let reason = 'logout';
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) reason = 'logout-unconfirmed';
  }
  setSession(null, reason);
  tellOtherTabs('logout');
}
