// Task 9 edges: every list pages by the API's cursor; a borrower search never shows stale results; a supported request
// that is retried (after a silent refresh or a network failure) sends the same Idempotency-Key.
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import { api, setSession } from '../src/api/client.js';
import * as f from './fixtures.js';

/** Serves `path` with one row and a next cursor on the first page; records every URL. */
function paged(path, row) {
  /** @type {string[]} */
  const urls = [];
  server.use(
    http.get(`${f.BASE}${path}`, ({ request }) => {
      urls.push(request.url);
      const second = new URL(request.url).searchParams.get('cursor') === 'page-2';
      return HttpResponse.json({
        ...f.page([row]),
        meta: { ...f.page([]).meta, nextCursor: second ? null : 'page-2' },
      });
    }),
  );
  return urls;
}

describe('task 9: every list pages by cursor', () => {
  it.each([
    ['/borrowers', '/borrowers', f.borrower, 'Borrowers'],
    ['/applications', '/loan-applications', f.application(), 'Applications'],
    ['/products', '/loan-products', f.product, 'Loan products'],
    ['/settings/users', '/users', f.member(), 'Users'],
    [`/borrowers/${f.BORROWER_ID}`, '/borrowers/:id/documents', { ...f.document, id: 'd1' }, 'Asha Example'],
    [`/applications/${f.APP_ID}`, '/loan-applications/:id/history', f.history[0], /^Application /],
  ])('%s asks for the next page with the cursor the API returned', async (route, path, row, title) => {
    const urls = paged(path, row);
    const { user } = renderAt(route);
    await heading(title);
    const next = await screen.findAllByRole('button', { name: 'Next page' });
    await user.click(next[0]);
    // A picker on the same page may read its own, larger pages; the list keeps its page size.
    await waitFor(() =>
      expect(urls.some((u) => u.includes('cursor=page-2') && !u.includes('limit=100'))).toBe(true),
    );
  });
});

describe('task 9: borrower search', () => {
  it('a new name filter, or editing the exact search, clears the previous exact result', async () => {
    server.use(
      http.post(`${f.BASE}/borrowers/search`, () =>
        HttpResponse.json(f.envelope([{ ...f.borrower, id: 'found-1', fullName: 'Found Example' }])),
      ),
    );
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    await user.type(screen.getByLabelText('Exact PAN or phone (+91…)'), 'ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('link', { name: 'Found Example' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search by name prefix'), 'As');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Found Example' })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('link', { name: 'Found Example' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Exact PAN or phone (+91…)'), 'X');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Found Example' })).not.toBeInTheDocument(),
    );
  });

  it('a slow earlier search that answers after a newer one is ignored', async () => {
    let call = 0;
    // The first answer is held until the second is on screen, then released: the order is forced, not timed.
    /** @type {() => void} */
    let releaseFirst = () => undefined;
    const firstHeld = new Promise((resolve) => {
      releaseFirst = () => resolve(undefined);
    });
    let firstAnswered = false;
    server.use(
      http.post(`${f.BASE}/borrowers/search`, async () => {
        call += 1;
        const mine = call;
        if (mine === 1) await firstHeld;
        if (mine === 1) firstAnswered = true;
        return HttpResponse.json(f.envelope([{ ...f.borrower, id: `r${mine}`, fullName: `Result ${mine}` }]));
      }),
    );
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    await user.type(screen.getByLabelText('Exact PAN or phone (+91…)'), 'ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('link', { name: 'Result 2' })).toBeInTheDocument();
    releaseFirst();
    await vi.waitFor(() => expect(firstAnswered).toBe(true));
    // Let the late answer reach the client and React: a few turns of the task queue, not a wall-clock wait.
    for (let i = 0; i < 5; i += 1) await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(screen.queryByRole('link', { name: 'Result 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Result 2' })).toBeInTheDocument();
  });
});

describe('task 9: a retried request keeps its Idempotency-Key', () => {
  it('the retry after a silent refresh sends the same key as the first attempt', async () => {
    setSession(f.session());
    /** @type {(string | null)[]} */
    const keys = [];
    let first = true;
    server.use(
      http.post(`${f.BASE}/loan-applications`, ({ request }) => {
        keys.push(request.headers.get('idempotency-key'));
        if (first) {
          first = false;
          return HttpResponse.json(f.apiError('TOKEN_EXPIRED', 'Access token expired.'), { status: 401 });
        }
        return HttpResponse.json(f.envelope(f.application()), { status: 201 });
      }),
    );
    await api('/loan-applications', { method: 'POST', body: {}, idempotent: true });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    expect(keys[1]).toBe(keys[0]);
  });

  it('a network failure is retried once with the same key; requests without idempotency are never retried', async () => {
    /** @type {(string | null)[]} */
    const keys = [];
    let first = true;
    server.use(
      http.post(`${f.BASE}/borrowers`, ({ request }) => {
        keys.push(request.headers.get('idempotency-key'));
        if (first) {
          first = false;
          return HttpResponse.error();
        }
        return HttpResponse.json(f.envelope(f.borrower), { status: 201 });
      }),
    );
    await api('/borrowers', { method: 'POST', body: {}, idempotent: true });
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    let calls = 0;
    server.use(
      http.patch(`${f.BASE}/borrowers/:id`, () => {
        calls += 1;
        return HttpResponse.error();
      }),
    );
    await expect(api('/borrowers/x', { method: 'PATCH', body: {} })).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
