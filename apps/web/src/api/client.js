// API client. The access token lives in this module only: never localStorage, sessionStorage or IndexedDB
// (NFR-SEC-06). Refresh uses the httpOnly cookie plus the X-CSRF header.
import { tellOtherTabs } from '../lib/session-broadcast.js';
import { answered, forgetKeys, keyOf } from './open-writes.js';
import { withTabLock } from './tab-lock.js';
import {
  ApiError,
  SessionEndedError,
  UnansweredError,
  deadline,
  isExpired,
  isFromProxy,
  sentBy,
  REQUEST_TIMEOUT_MS,
  TRANSFER_TIMEOUT_MS,
} from './failures.js';

export { REFRESH_LOCK } from './tab-lock.js';
export {
  ApiError,
  SessionEndedError,
  UnansweredError,
  REQUEST_TIMEOUT_MS,
  TRANSFER_TIMEOUT_MS,
} from './failures.js';

/** @typedef {'expired' | 'logout' | 'logout-unconfirmed'} EndReason */
/** @typedef {import('@credx/contracts/responses').Session} Session */
/** @typedef {(session: Session | null, reason: EndReason) => void} SessionListener */
/**
 * @typedef {{ method?: string, body?: unknown, ifMatch?: number, form?: FormData, file?: boolean, idempotent?: boolean,
 *   idempotencyKey?: string, usesCookie?: boolean, holdsLock?: boolean }} RequestOptions `file` when the answer is a file,
 *   not JSON; `usesCookie` for the routes that read the refresh cookie and so ask for the X-CSRF header; `holdsLock` when
 *   the caller has the tab lock, which a refresh would otherwise wait for
 */

const BASE = import.meta.env.VITE_API_BASE_PATH ?? '/api/v1';
/** @type {string | null} */
let accessToken = null;
/** @type {SessionListener | null} */
let onSession = null;
/** Whose session this tab holds; null when signed out. @type {string | null} */
let identity = null;
/** Aborted, and replaced, when the session ends or passes to another user or organization. */
let current = new AbortController();

/** @param {AbortSignal} owner the signal of the session the work began under */
function assertStillCurrent(owner) {
  if (owner.aborted) throw new SessionEndedError();
}

/** @param {SessionListener} fn */
export function setSessionListener(fn) {
  onSession = fn;
}

/** The user and organization a session belongs to; a token refresh keeps it. @param {Session | null} session */
export const identityOf = (session) => (session ? `${session.user.id}:${session.organization.id}` : null);

/** @param {Session | null} session null ends it @param {EndReason} [reason] why it ended */
export function setSession(session, reason = 'expired') {
  const next = identityOf(session);
  if (next === null || next !== identity) {
    current.abort();
    current = new AbortController();
    refreshing = null;
    forgetKeys();
  }
  identity = next;
  accessToken = session?.accessToken ?? null;
  onSession?.(session, reason);
}

/** Starts the session that a login, registration or invitation returned. @param {Session} session */
export function startSession(session) {
  setSession(session);
  tellOtherTabs('login');
}

/** @param {AbortSignal} owner @returns {Promise<Session>} */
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
    throw limit.error('read');
  });
  const body = await readBody(r, {}, limit);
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

/** @type {Promise<Session> | null} */
let refreshing = null;
/** One refresh per tab at a time, and one per browser at a time across tabs. @returns {Promise<Session>} */
export async function refresh() {
  if (refreshing) return refreshing;
  const owner = current.signal;
  /** @type {Promise<Session>} */
  const mine = withTabLock(() => refreshRequest(owner)).finally(() => {
    if (refreshing === mine) refreshing = null;
  });
  refreshing = mine;
  return mine;
}

/** @param {RequestOptions} opts */
function headersFor(opts) {
  /** @type {Record<string, string>} */
  const headers = {};
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.ifMatch !== undefined) headers['If-Match'] = `"${opts.ifMatch}"`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.usesCookie) headers['X-CSRF'] = '1';
  return headers;
}

/** @param {RequestOptions} opts */
const bodyFor = (opts) => opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);

/**
 * One API call that answers with JSON; `T` is its body.
 * @template T @param {string} path @param {RequestOptions} [opts] @returns {Promise<T>}
 */
export const api = async (path, opts = {}) => (await request(path, opts)).body;

/** One API call that answers with a file. @param {string} path @returns {Promise<Blob>} */
export const apiFile = async (path) => (await request(path, { file: true })).body;

/** @param {string} path @param {RequestOptions} options */
async function request(path, options) {
  const idempotencyKey = options.idempotent ? keyOf(path, options) : undefined;
  const answer = await attempt(path, { ...options, idempotencyKey });
  if (idempotencyKey) answered(path, options, idempotencyKey);
  return answer;
}

/**
 * Sends the request, refreshing an expired token once. A request the API accepts an Idempotency-Key for (`idempotent`)
 * is sent once more after a network failure. It keeps its key until it succeeds (open-writes.js), so the server
 * applies it at most once.
 * @param {string} path @param {RequestOptions} opts @param {{ resent?: boolean, refreshed?: boolean }} [done]
 */
async function attempt(path, opts, done = {}) {
  const owner = current.signal;
  const limit = deadline(owner, limitFor(opts));
  const res = await send(path, opts, limit).catch((err) => {
    if (opts.idempotent && !done.resent) return null;
    throw err;
  });
  assertStillCurrent(owner);
  if (!res) return attempt(path, opts, { ...done, resent: true });
  const body = await readBody(res, opts, limit);
  limit.done();
  assertStillCurrent(owner);
  if (isFromProxy(res, body)) {
    if (opts.idempotent && !done.resent) return attempt(path, opts, { ...done, resent: true });
    throw new UnansweredError('NETWORK', sentBy(opts));
  }
  if (!done.refreshed && isExpired(res, body)) {
    await (opts.holdsLock ? refreshRequest(owner) : refresh());
    assertStillCurrent(owner);
    return attempt(path, opts, { ...done, refreshed: true });
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return { body };
}

/** @param {RequestOptions} opts */
const limitFor = (opts) => (opts.form || opts.file ? TRANSFER_TIMEOUT_MS : REQUEST_TIMEOUT_MS);

/** @param {string} path @param {RequestOptions} opts @param {ReturnType<typeof deadline>} limit */
async function send(path, opts, limit) {
  try {
    return await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers: headersFor(opts),
      credentials: 'include',
      body: bodyFor(opts),
      signal: limit.signal,
    });
  } catch {
    limit.done();
    throw limit.error(sentBy(opts));
  }
}

/**
 * The file asked for, or the JSON body. A success whose body is cut off is a failure; an error without one keeps its
 * status. @param {Response} res @param {RequestOptions} opts @param {ReturnType<typeof deadline>} limit
 */
async function readBody(res, opts, limit) {
  if (res.status === 204) return null;
  return (opts.file && res.ok ? res.blob() : res.json()).catch(() => {
    if (res.ok) throw limit.error(sentBy(opts));
    return null;
  });
}
/**
 * Asks the API to end the session. Its answer clears the refresh cookie, so it holds the tab lock: a login in another tab
 * waits, and keeps the cookie it gets. Not sent when the session has ended or changed hands before its turn came.
 * @param {string} path @param {RequestOptions} [opts]
 */
function endOnServer(path, opts) {
  const owner = current.signal;
  return withTabLock(async () => {
    assertStillCurrent(owner);
    await api(path, { ...opts, method: 'POST', holdsLock: true });
  });
}

/**
 * Always signs out here and in the other tabs. When the server did not confirm it, the reason says so, because the
 * refresh cookie may still open the session. A 401 means the server had already ended it. When the session has ended or
 * passed to somebody else meanwhile, through another tab, there is nothing left to end.
 */
export async function logout() {
  const owner = current.signal;
  /** @type {EndReason} */
  let reason = 'logout';
  try {
    await endOnServer('/auth/logout', { usesCookie: true });
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) reason = 'logout-unconfirmed';
  }
  if (owner.aborted) return;
  setSession(null, reason);
  tellOtherTabs('logout');
}

/** Ends every session of the user. Unlike logout, a failure keeps this session: the other devices are still logged in. */
export async function logoutEverywhere() {
  await endOnServer('/auth/logout-all');
  setSession(null, 'logout');
  tellOtherTabs('logout');
}
