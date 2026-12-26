// API client. The access token lives in this module only: never localStorage, sessionStorage or IndexedDB
// (NFR-SEC-06). Refresh uses the httpOnly cookie plus the X-CSRF header.
const BASE = import.meta.env.VITE_API_BASE_PATH ?? '/api/v1';
let accessToken = null;
/** @type {((session: unknown) => void) | null} */
let onSession = null;

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code ?? 'INTERNAL_ERROR';
    this.details = body?.error?.details ?? [];
  }
}

export function setSessionListener(fn) {
  onSession = fn;
}

export function setSession(session) {
  accessToken = session?.accessToken ?? null;
  onSession?.(session);
}

/** Web Lock that serializes refresh across the tabs of one browser (they share the refresh cookie). */
export const REFRESH_LOCK = 'credx-session-refresh';
/** How long a tab waits for another tab's refresh before refreshing anyway. */
const LOCK_WAIT_MS = 10_000;

async function refreshRequest() {
  const r = await fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF': '1' },
  });
  const body = await r.json().catch(() => null);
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
  refreshing ??= withTabLock(refreshRequest).finally(() => {
    refreshing = null;
  });
  return refreshing;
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
  const res = await send(path, opts, retried);
  if (res === RETRY) return api(path, opts, true);
  if (opts.raw && res.ok) return res;
  const body = await readBody(res);
  if (!retried && isExpired(res, body)) {
    await refresh();
    return api(path, opts, true);
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body;
}

const RETRY = Symbol('retry');

/** An idempotent request gets its key once, before the first attempt. */
const withKey = (opts) =>
  opts.idempotent && !opts.idempotencyKey ? { ...opts, idempotencyKey: crypto.randomUUID() } : opts;

/** The fetch; a network failure of an idempotent request asks for one retry (with the same key). */
async function send(path, opts, retried) {
  try {
    return await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers: headersFor(path, opts),
      credentials: 'include',
      body: bodyFor(opts),
    });
  } catch (err) {
    if (opts.idempotent && !retried) return RETRY;
    throw err;
  }
}

const readBody = (res) => (res.status === 204 ? null : res.json().catch(() => null));
const isExpired = (res, body) => res.status === 401 && body?.error?.code === 'TOKEN_EXPIRED';

export async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    setSession(null);
  }
}
