// Starting a session, losing it and coming back to the page first asked for (A2).
import { http, HttpResponse } from 'msw';
import { act, screen } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { auth, server, capture } from './msw.js';
import { api, setSession } from '../src/api/client.js';
import { isInternalPath, returnPathFor } from '../src/lib/return-path.js';
import { RETRY_DELAYS_MS } from '../src/lib/session-retry.js';
import * as f from './fixtures.js';

const OTHER_USER = '01900000-0000-7000-8000-0000000000b2';
const refreshFails = (/** @type {number} */ status) =>
  server.use(
    http.post(`${f.BASE}/auth/refresh`, () =>
      status === 0
        ? HttpResponse.error()
        : HttpResponse.json(f.apiError('UNAVAILABLE', 'Try later.'), { status }),
    ),
  );

/** @param {import('@testing-library/user-event').UserEvent} user @param {string} [userId] */
async function logIn(user, userId = f.USER_ID) {
  const session = f.session();
  capture('post', '/auth/login', { body: f.envelope({ ...session, user: { ...session.user, id: userId } }) });
  await user.type(screen.getByLabelText('Email'), 'owner@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('first refresh', () => {
  afterEach(() => vi.useRealTimers());

  it.each([429, 503, 0])(
    'a passing failure (%i) waits, then offers Try again, never the login page',
    async (status) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      refreshFails(status);
      const { user } = renderAt('/borrowers');
      expect(await screen.findByText(/trying again/i)).toBeInTheDocument();
      for (const delay of RETRY_DELAYS_MS) {
        expect(screen.queryByRole('heading', { name: 'Log in' })).not.toBeInTheDocument();
        await act(() => vi.advanceTimersByTimeAsync(delay));
      }
      const again = await screen.findByRole('button', { name: 'Try again' });
      expect(screen.queryByRole('heading', { name: 'Log in' })).not.toBeInTheDocument();
      vi.useRealTimers();
      server.resetHandlers();
      await user.click(again);
      await heading('Borrowers');
    },
  );

  it('that failed is forgotten after a login: a logout then leads to the login page', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    refreshFails(503);
    const { user } = renderAt('/login');
    await heading('Log in');
    for (const delay of RETRY_DELAYS_MS) await act(() => vi.advanceTimersByTimeAsync(delay + 100));
    vi.useRealTimers();
    server.resetHandlers();
    await logIn(user);
    await heading('Dashboard');
    capture('post', '/auth/logout', { status: 204 });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await heading('Log in');
    expect(screen.queryByText(/You have not been logged out/)).not.toBeInTheDocument();
  });

  it('401 shows the login page at once', async () => {
    renderAt('/borrowers', { role: null });
    await heading('Log in');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a refresh inside a request', () => {
  it('that fails for a passing reason keeps the session and what was typed', async () => {
    const { user } = renderAt('/borrowers/new');
    const name = await screen.findByLabelText('Full name');
    await user.type(name, 'Typed Example');
    refreshFails(503);
    capture('get', '/borrowers', { status: 401, body: f.apiError('TOKEN_EXPIRED', 'x') });
    await expect(api('/borrowers')).rejects.toMatchObject({ status: 503 });
    expect(name).toHaveValue('Typed Example');
    expect(screen.getByLabelText('Full name')).toBe(name);
  });
});

describe('return path', () => {
  it('returns to the page first asked for, with its query string', async () => {
    const { user } = renderAt('/applications?status=DRAFT', { role: null });
    await heading('Log in');
    await logIn(user);
    await heading('Applications');
    expect(screen.getByTestId('location')).toHaveTextContent('/applications?status=DRAFT');
  });

  it('an expired session returns the same user, but not the next one, to the page', async () => {
    for (const [userId, title] of [
      [f.USER_ID, 'Borrowers'],
      [OTHER_USER, 'Dashboard'],
    ]) {
      const { user, unmount } = renderAt('/borrowers');
      await heading('Borrowers');
      auth.role = null;
      capture('get', '/borrowers', { status: 401, body: f.apiError('TOKEN_EXPIRED', 'x') });
      await act(() => api('/borrowers').catch(() => null));
      await heading('Log in');
      server.resetHandlers();
      await logIn(user, userId);
      await heading(title);
      unmount();
      act(() => setSession(null));
    }
  });

  it('a session that ends during a save says that nothing was saved', async () => {
    server.use(
      http.post(`${f.BASE}/borrowers`, () => {
        auth.role = null;
        return HttpResponse.json(f.apiError('TOKEN_EXPIRED', 'x'), { status: 401 });
      }),
    );
    const { user } = renderAt('/borrowers/new');
    await heading('New borrower');
    await user.type(screen.getByLabelText('Full name'), 'Asha Example');
    await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
    await user.type(screen.getByLabelText('PAN'), 'ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    await heading('Log in');
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has ended');
    // Another refused refresh, such as that of a request still under way, does not take the explanation away.
    await act(() => api('/borrowers').catch(() => null));
    expect(screen.getByRole('alert')).toHaveTextContent('not saved');
  });

  it('a logout leaves no return path', async () => {
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    capture('post', '/auth/logout', { status: 204 });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await heading('Log in');
    await logIn(user);
    await heading('Dashboard');
  });

  it.each([
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    'https://evil.com/borrowers',
    'javascript:alert(1)',
    'borrowers',
    '',
    null,
    '/login',
  ])('refuses %j', (raw) => {
    expect(isInternalPath(raw)).toBe(false);
    expect(returnPathFor({ returnTo: raw }, 'u')).toBe('/');
  });

  it('accepts an internal path with a query string', () => {
    expect(returnPathFor({ returnTo: '/applications?status=DRAFT#x' }, 'u')).toBe(
      '/applications?status=DRAFT#x',
    );
  });
});

describe('logout that the server did not confirm', () => {
  it.each([500, 503])('signs out here and says the session may still be open (%i)', async (status) => {
    const { user } = renderAt('/');
    await heading('Dashboard');
    capture('post', '/auth/logout', { status, body: f.apiError('INTERNAL_ERROR', 'x') });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await heading('Log in');
    expect(screen.getByRole('alert')).toHaveTextContent(/may still be open/i);
  });

  it('says nothing when the server had already ended the session', async () => {
    const { user } = renderAt('/');
    await heading('Dashboard');
    capture('post', '/auth/logout', { status: 401, body: f.apiError('UNAUTHENTICATED', 'x') });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await heading('Log in');
    expect(screen.queryByText(/may still be open/i)).not.toBeInTheDocument();
  });
});

describe('a session the server has ended (password change, logout elsewhere, deactivation)', () => {
  /** Counts the refreshes; `alive` says whether they succeed. @param {boolean} alive */
  function countRefreshes(alive) {
    const count = { refreshes: 0 };
    server.use(
      http.post(`${f.BASE}/auth/refresh`, () => {
        count.refreshes += 1;
        return alive
          ? HttpResponse.json(f.envelope(f.session()))
          : HttpResponse.json(f.apiError('UNAUTHENTICATED', 'Authentication required.'), { status: 401 });
      }),
    );
    return count;
  }
  async function openDashboard() {
    const view = renderAt('/');
    await screen.findByText('Applications: Draft'); // its data is there, so its read is over
    return view;
  }
  const everyReadSaysEnded = () =>
    server.use(
      http.get(`${f.BASE}/*`, () =>
        HttpResponse.json(f.apiError('TOKEN_EXPIRED', 'Your session has ended.'), { status: 401 }),
      ),
    );

  it('goes to the login page after one refresh, and the same person comes back to the page they opened', async () => {
    const { user } = await openDashboard();
    const count = countRefreshes(false);
    everyReadSaysEnded();
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    await heading('Log in');
    expect(count.refreshes).toBe(1);

    server.resetHandlers();
    await logIn(user);
    await heading('Borrowers');
  });

  it('and someone else who logs in there does not get that page', async () => {
    const { user } = await openDashboard();
    countRefreshes(false);
    everyReadSaysEnded();
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    await heading('Log in');
    server.resetHandlers();
    await logIn(user, OTHER_USER);
    await heading('Dashboard');
  });

  it('a token refused again right after its refresh is an error on the page, not a loop and not a logout', async () => {
    // During a rollout an API process of the earlier release may issue a token that the new one does not accept.
    const { user } = await openDashboard();
    const count = countRefreshes(true);
    everyReadSaysEnded();
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(count.refreshes).toBe(1);
    expect(screen.queryByRole('heading', { name: 'Log in' })).not.toBeInTheDocument();
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Asha Example')).toBeInTheDocument();
  });
});
