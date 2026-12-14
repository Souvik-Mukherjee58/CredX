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

let refreshing = null;
export async function refresh() {
  refreshing ??= fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF': '1' },
  })
    .then(async (r) => {
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new ApiError(r.status, body);
      setSession(body.data);
      return body.data;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function headersFor(path, opts) {
  const headers = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.ifMatch !== undefined) headers['If-Match'] = `"${opts.ifMatch}"`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (path.startsWith('/auth/logout')) headers['X-CSRF'] = '1';
  return headers;
}

const bodyFor = (opts) => opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);

/**
 * @param {string} path @param {{ method?: string, body?: unknown, ifMatch?: number, form?: FormData, raw?: boolean }} [opts]
 */
export async function api(path, opts = {}, retried = false) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers: headersFor(path, opts),
    credentials: 'include',
    body: bodyFor(opts),
  });
  if (opts.raw && res.ok) return res;
  const body = await readBody(res);
  if (!retried && isExpired(res, body)) {
    await refresh();
    return api(path, opts, true);
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body;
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
