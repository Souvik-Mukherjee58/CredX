// One tab, two users: nothing cached for the first user reaches the second (A1).
import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server, capture } from './msw.js';
import { api, refresh, setSession, setSessionListener, SessionEndedError } from '../src/api/client.js';
import { SESSION_CHANNEL, tellOtherTabs } from '../src/lib/session-broadcast.js';
import * as f from './fixtures.js';

const USER_B = '01900000-0000-7000-8000-0000000000b2';
const sessionB = () => ({
  ...f.session(),
  accessToken: 'token-b',
  user: { id: USER_B, email: 'b@example.com', fullName: 'Second Example' },
});

/** A response held until the test lets it go. */
function gate() {
  /** @type {() => void} */
  let open = () => {};
  const opened = new Promise((resolve) => {
    open = () => resolve(undefined);
  });
  return { open, opened };
}

async function logOutAndLogInAsB(/** @type {import('@testing-library/user-event').UserEvent} */ user) {
  capture('post', '/auth/logout', { status: 204 });
  await user.click(screen.getByRole('button', { name: 'Log out' }));
  await heading('Log in');
  capture('post', '/auth/login', { body: f.envelope(sessionB()) });
  await user.type(screen.getByLabelText('Email'), 'b@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  await heading('Dashboard');
}

describe('cache isolation between users in one tab', () => {
  it('user B never sees user A’s unmasked borrower while B’s own request is slow', async () => {
    const { user, client } = renderAt(`/borrowers/${f.BORROWER_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Show PAN and phone' }));
    expect(await screen.findByText('ABCDE1234F')).toBeInTheDocument();

    await logOutAndLogInAsB(user);
    expect(client.getQueryCache().findAll({ queryKey: ['borrower'] })).toEqual([]);

    const slow = gate();
    server.use(
      http.get(`${f.BASE}/borrowers`, async () => {
        await slow.opened;
        return HttpResponse.json(f.page([{ ...f.borrower, fullName: 'Borrower Of B' }]));
      }),
    );
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    await heading('Borrowers');
    expect(screen.queryByText('Asha Example')).not.toBeInTheDocument();
    slow.open();
    expect(await screen.findByText('Borrower Of B')).toBeInTheDocument();
  });

  it('a response that arrives after logout does not refill the cache', async () => {
    const slow = gate();
    server.use(
      http.get(`${f.BASE}/borrowers`, async () => {
        await slow.opened;
        return HttpResponse.json(f.page([f.borrower]));
      }),
    );
    const { user, client } = renderAt('/borrowers');
    await heading('Borrowers');
    capture('post', '/auth/logout', { status: 204 });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await heading('Log in');
    slow.open();
    await new Promise((r) => setTimeout(r, 50));
    expect(
      client
        .getQueryCache()
        .findAll({ queryKey: ['borrowers'] })
        .filter((q) => q.state.data),
    ).toEqual([]);
  });

  it('a refresh that answers after logout does not restore the session', async () => {
    const slow = gate();
    server.use(
      http.post(`${f.BASE}/auth/refresh`, async () => {
        await slow.opened;
        return HttpResponse.json(f.envelope(f.session()));
      }),
    );
    setSession(f.session());
    const pending = refresh().catch((e) => e);
    setSession(null);
    const listener = vi.fn();
    setSessionListener(listener);
    slow.open();
    expect(await pending).toBeInstanceOf(SessionEndedError);
    expect(listener).not.toHaveBeenCalled();
  });

  it('a write that meets an expired token is not repeated as the user who has since signed in', async () => {
    setSession(f.session());
    const writes = capture('post', '/borrowers', { status: 401, body: f.apiError('TOKEN_EXPIRED', 'x') });
    server.use(http.post(`${f.BASE}/auth/refresh`, () => HttpResponse.json(f.envelope(sessionB()))));
    await expect(api('/borrowers', { method: 'POST', body: {}, idempotent: true })).rejects.toBeInstanceOf(
      SessionEndedError,
    );
    expect(writes).toHaveLength(1);
  });

  it('a token refresh for the same user keeps the cache', async () => {
    const { client } = renderAt('/borrowers');
    expect(await screen.findByText('Asha Example')).toBeInTheDocument();
    setSession({ ...f.session(), accessToken: 'rotated' });
    expect(client.getQueryCache().findAll({ queryKey: ['borrowers'] })).not.toHaveLength(0);
    expect(screen.getByText('Asha Example')).toBeInTheDocument();
  });

  it('a change of organization for the same user clears the cache', async () => {
    const { client } = renderAt('/borrowers');
    expect(await screen.findByText('Asha Example')).toBeInTheDocument();
    setSession({ ...f.session(), organization: { id: 'other-org', name: 'Other', slug: 'other' } });
    expect(
      client
        .getQueryCache()
        .findAll({ queryKey: ['borrowers'] })
        .filter((q) => q.state.data),
    ).toEqual([]);
  });
});

describe('logout across tabs', () => {
  it('logging out here tells the other tabs', async () => {
    const other = new BroadcastChannel(SESSION_CHANNEL);
    /** @type {unknown[]} */
    const heard = [];
    other.onmessage = (e) => heard.push(e.data);
    const { user } = renderAt('/');
    await heading('Dashboard');
    capture('post', '/auth/logout', { status: 204 });
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(heard).toContainEqual({ type: 'logout' }));
    other.close();
  });

  it('a logout in another tab signs this tab out and clears its cache', async () => {
    const { client } = renderAt('/borrowers');
    expect(await screen.findByText('Asha Example')).toBeInTheDocument();
    const other = new BroadcastChannel(SESSION_CHANNEL);
    other.postMessage({ type: 'logout' });
    await heading('Log in');
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    other.close();
  });

  it('a logout in another tab does not throw away a login on its way in a tab without a session', async () => {
    const other = new BroadcastChannel(SESSION_CHANNEL);
    const answer = gate();
    let asked = false;
    server.use(
      http.post(`${f.BASE}/auth/login`, async () => {
        asked = true;
        await answer.opened;
        return HttpResponse.json(f.envelope(f.session()));
      }),
    );
    const { user } = renderAt('/login', { role: null });
    await heading('Log in');
    await user.type(screen.getByLabelText('Email'), 'b@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(asked).toBe(true));
    other.postMessage({ type: 'logout' });
    await new Promise((resolve) => setTimeout(resolve, 50)); // the message has arrived
    answer.open();
    await heading('Dashboard');
    other.close();
  });
});

describe('without BroadcastChannel', () => {
  it('falls back to storage events, in both directions', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    renderAt('/');
    await heading('Dashboard');
    window.dispatchEvent(new StorageEvent('storage', { key: SESSION_CHANNEL, newValue: 'logout:1' }));
    await heading('Log in');
    tellOtherTabs('logout');
    expect(localStorage.getItem(SESSION_CHANNEL)).toMatch(/^logout:/);
    localStorage.clear();
    vi.unstubAllGlobals();
  });
});
