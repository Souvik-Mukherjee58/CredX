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
    server.use(http.get(`${f.BASE}/dashboard/summary`, () => new HttpResponse('oops', { status: 500 })));
    const err = await api('/dashboard/summary').catch((e) => e);
    expect([err.message, err.code]).toEqual(['Request failed (500)', 'INTERNAL_ERROR']);
  });

  it.each([502, 504])(
    'a %i of the proxy means that the API gave no answer: nobody knows whether a write was applied',
    async (status) => {
      const proxied = () => new HttpResponse('<html><h1>Bad Gateway</h1></html>', { status });
      server.use(
        http.get(`${f.BASE}/dashboard/summary`, proxied),
        http.patch(`${f.BASE}/borrowers/1`, proxied),
      );
      const read = await api('/dashboard/summary').catch((e) => e);
      expect([read.name, read.message]).toEqual([
        'UnansweredError',
        expect.stringMatching(/could not be reached/),
      ]);
      const write = await api('/borrowers/1', { method: 'PATCH', body: {} }).catch((e) => e);
      expect([write.name, write.message]).toEqual([
        'UnansweredError',
        expect.stringMatching(/may have been saved/),
      ]);
    },
  );

  it('a write with an Idempotency-Key is sent once more, with the same key, after a 502 of the proxy', async () => {
    const keys = [];
    server.use(
      http.post(`${f.BASE}/loan-products`, ({ request }) => {
        keys.push(request.headers.get('idempotency-key'));
        return keys.length === 1 ? new HttpResponse('', { status: 502 }) : HttpResponse.json(f.envelope({}));
      }),
    );
    await api('/loan-products', { method: 'POST', body: {}, idempotent: true });
    expect(keys).toEqual([expect.any(String), keys[0]]);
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
