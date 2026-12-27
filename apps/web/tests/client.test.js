// API client: bearer token in memory only, one silent refresh on TOKEN_EXPIRED, error envelope (NFR-SEC-06).
import { http, HttpResponse } from 'msw';
import {
  api,
  apiFile,
  refresh,
  logout,
  setSession,
  setSessionListener,
  ApiError,
} from '../src/api/client.js';
import { query } from '../src/api/endpoints.js';
import { server, capture } from './msw.js';
import * as f from './fixtures.js';

describe('api client', () => {
  it('sends the access token and retries once after a silent refresh on TOKEN_EXPIRED', async () => {
    setSession(f.session());
    /** @type {(string | null)[]} */
    const seen = [];
    let first = true;
    server.use(
      http.get(`${f.BASE}/borrowers`, ({ request }) => {
        seen.push(request.headers.get('authorization'));
        if (first) {
          first = false;
          return HttpResponse.json(f.apiError('TOKEN_EXPIRED', 'Access token expired.'), { status: 401 });
        }
        return HttpResponse.json(f.page([]));
      }),
    );
    const body = await api('/borrowers');
    expect(body.data).toEqual([]);
    expect(seen).toEqual(['Bearer test-access-token', 'Bearer test-access-token']);
  });

  it('turns an error envelope into an ApiError with code and details', async () => {
    server.use(
      http.get(`${f.BASE}/borrowers`, () =>
        HttpResponse.json(
          f.apiError('VALIDATION_FAILED', 'Request validation failed.', [{ path: 'q', message: 'bad' }]),
          {
            status: 400,
          },
        ),
      ),
    );
    const err = await api('/borrowers').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect([err.status, err.code, err.details]).toEqual([
      400,
      'VALIDATION_FAILED',
      [{ path: 'q', message: 'bad' }],
    ]);
  });

  it('uses a generic message and INTERNAL_ERROR when the body is not JSON', async () => {
    server.use(http.get(`${f.BASE}/dashboard/summary`, () => new HttpResponse('oops', { status: 502 })));
    const err = await api('/dashboard/summary').catch((e) => e);
    expect([err.message, err.code]).toEqual(['Request failed (502)', 'INTERNAL_ERROR']);
  });

  it('returns the file of a download', async () => {
    server.use(
      http.get(`${f.BASE}/documents/:id/content`, () => new HttpResponse('%PDF-1.4', { status: 200 })),
    );
    const file = await apiFile('/documents/x/content');
    expect(await file.text()).toBe('%PDF-1.4');
  });

  it('a download cut off half-way says so in words a person can use', async () => {
    let part = 0;
    const cutOff = new ReadableStream({
      pull: (c) => (part++ ? c.error(new TypeError('network error')) : c.enqueue(new Uint8Array(10))),
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(cutOff));
    await expect(apiFile('/documents/x/content')).rejects.toThrow(
      'CredX could not be reached. Check your connection and try again.',
    );
  });

  it('a refresh whose answer is cut off says so in words a person can use, and keeps the session', async () => {
    setSession(f.session());
    const listener = vi.fn();
    setSessionListener(listener);
    server.use(http.post(`${f.BASE}/auth/refresh`, () => new HttpResponse('{"data":{"accessTok')));
    await expect(refresh()).rejects.toThrow(
      'CredX could not be reached. Check your connection and try again.',
    );
    expect(listener).not.toHaveBeenCalled();
  });

  it('a failed refresh rejects with ApiError and leaves no session', async () => {
    const listener = vi.fn();
    setSessionListener(listener);
    server.use(
      http.post(`${f.BASE}/auth/refresh`, () =>
        HttpResponse.json(f.apiError('UNAUTHENTICATED', 'x'), { status: 401 }),
      ),
    );
    await expect(refresh()).rejects.toBeInstanceOf(ApiError);
    expect(listener).not.toHaveBeenCalled();
  });

  it('logout sends X-CSRF and ends the session as unconfirmed when the call fails', async () => {
    const listener = vi.fn();
    setSessionListener(listener);
    setSession(f.session());
    const calls = capture('post', '/auth/logout', { status: 500, body: f.apiError('INTERNAL_ERROR', 'x') });
    await logout();
    expect(calls[0].headers.get('x-csrf')).toBe('1');
    expect(listener).toHaveBeenLastCalledWith(null, 'logout-unconfirmed');
  });

  it('builds query strings without empty values', () => {
    expect(query({ q: '', limit: 100, status: undefined })).toBe('?limit=100');
    expect(query({})).toBe('');
  });
});
