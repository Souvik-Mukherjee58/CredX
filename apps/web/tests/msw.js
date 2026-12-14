// MSW server with a read-only default API. Tests add write handlers with server.use() and inspect what was sent.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import * as f from './fixtures.js';

/** Current signed-in role for the refresh handler; null means signed out. */
export const auth = { role: /** @type {string | null} */ ('ORG_OWNER') };

const json = (/** @type {unknown} */ body, status = 200) => HttpResponse.json(body, { status });

export const defaultHandlers = [
  http.post(`${f.BASE}/auth/refresh`, () =>
    auth.role
      ? json(f.envelope(f.session(auth.role)))
      : json(f.apiError('UNAUTHENTICATED', 'Authentication required.'), 401),
  ),
  http.get(`${f.BASE}/dashboard/summary`, () =>
    json(
      f.envelope({
        applicationsByStatus: { DRAFT: 2, WITHDRAWN: 1 },
        borrowersTotal: 3,
        generatedAt: '2026-12-01T10:00:00.000Z',
      }),
    ),
  ),
  http.get(`${f.BASE}/borrowers`, () => json(f.page([f.borrower]))),
  http.get(`${f.BASE}/borrowers/:id`, ({ request }) => {
    const unmask = new URL(request.url).searchParams.get('unmask') === 'true';
    return json(
      f.envelope(unmask ? { ...f.borrower, pan: 'ABCDE1234F', phone: '+910000000000' } : f.borrower),
    );
  }),
  http.get(`${f.BASE}/borrowers/:id/documents`, () => json(f.page([]))),
  http.get(`${f.BASE}/loan-products`, () => json(f.page([f.product]))),
  http.get(`${f.BASE}/loan-applications`, () => json(f.page([f.application()]))),
  http.get(`${f.BASE}/loan-applications/:id`, () => json(f.envelope(f.application()))),
  http.get(`${f.BASE}/loan-applications/:id/history`, () => json(f.page(f.history))),
  http.get(`${f.BASE}/organizations/current`, () => json(f.envelope(f.organization))),
  http.get(`${f.BASE}/users`, () => json(f.page([f.member()]))),
];

export const server = setupServer(...defaultHandlers);

/**
 * Answers one method and path with `reply` and records every request body sent to it.
 * @param {'post' | 'patch' | 'delete'} method @param {string} path
 * @param {{ status?: number, body?: unknown }} [reply]
 */
export function capture(method, path, reply = {}) {
  /** @type {{ body: unknown, headers: Headers, url: string }[]} */
  const calls = [];
  server.use(
    http[method](`${f.BASE}${path}`, async ({ request }) => {
      const text = await request.text();
      const isJson = (request.headers.get('content-type') ?? '').includes('application/json');
      calls.push({
        body: isJson && text ? JSON.parse(text) : text,
        headers: request.headers,
        url: request.url,
      });
      const status = reply.status ?? 200;
      return status === 204 ? new HttpResponse(null, { status }) : json(reply.body ?? f.envelope({}), status);
    }),
  );
  return calls;
}
