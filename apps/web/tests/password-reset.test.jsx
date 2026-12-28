// Setting a new password with a link (FR-IAM-10).
import { http, HttpResponse, delay } from 'msw';
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { App, newQueryClient } from '../src/app.jsx';
import { SessionProvider } from '../src/session.jsx';
import { isInternalPath } from '../src/lib/return-path.js';
import { renderAt, heading } from './render.jsx';
import { auth, capture, server } from './msw.js';
import * as f from './fixtures.js';

const TOKEN = 'A'.repeat(43);
const NEW = 'another-long-secret-phrase';

/** Opens an address as the browser does, StrictMode included. @param {string} address */
function open(address) {
  auth.role = null;
  const router = createMemoryRouter([{ path: '*', element: <App /> }], {
    initialEntries: ['/login', address],
  });
  render(
    <StrictMode>
      <QueryClientProvider client={newQueryClient()}>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return { router, user: userEvent.setup() };
}

/** @param {import('@testing-library/user-event').UserEvent} user @param {string} [again] */
async function setPassword(user, again = NEW) {
  await user.type(await screen.findByLabelText('New password'), NEW);
  await user.type(screen.getByLabelText('New password again'), again);
  await user.click(screen.getByRole('button', { name: 'Set password' }));
}

describe('the password reset page', () => {
  it('takes the token out of the address, sends it once and logs nobody in', async () => {
    const calls = capture('post', '/auth/password-reset/confirm', { status: 204 });
    const { router, user } = open(`/password-reset#token=${TOKEN}`);
    await heading('Set a new password');
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(router.state.location.pathname).toBe('/password-reset');
    await setPassword(user);
    await heading('Password set');
    expect(calls.map((c) => c.body)).toEqual([{ token: TOKEN, newPassword: NEW }]);
    await user.click(screen.getByRole('link', { name: 'Go to the login page' }));
    await heading('Log in');
    // Replaced in the history, too: going back does not bring it up again.
    await router.navigate(-1);
    expect(router.state.location.hash).toBe('');
  });

  it('says so when the link does not work, and keeps the page', async () => {
    server.use(
      http.post(`${f.BASE}/auth/password-reset/confirm`, () =>
        HttpResponse.json(f.apiError('NOT_FOUND', 'This link does not work.'), { status: 404 }),
      ),
    );
    const { user } = open(`/password-reset#token=${TOKEN}`);
    await setPassword(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('This link does not work.');
    expect(screen.getByLabelText('New password')).toHaveValue(NEW);
  });

  it('shows what the policy says at the field, and sends nothing when the two differ', async () => {
    const calls = capture('post', '/auth/password-reset/confirm', {
      status: 400,
      body: f.apiError('VALIDATION_FAILED', 'Password does not meet the policy.', [
        { path: 'newPassword', message: 'Password is too common; choose another.' },
      ]),
    });
    const { user } = open(`/password-reset#token=${TOKEN}`);
    await setPassword(user, `${NEW}-2`);
    expect(await screen.findByText('The two new passwords differ')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await user.clear(screen.getByLabelText('New password again'));
    await user.type(screen.getByLabelText('New password again'), NEW);
    await user.click(screen.getByRole('button', { name: 'Set password' }));
    expect(await screen.findByText('Password is too common; choose another.')).toBeInTheDocument();
  });

  it('works in a browser that still has a session, however late that is known', async () => {
    const calls = capture('post', '/auth/password-reset/confirm', { status: 204 });
    let answer;
    const late = new Promise((resolve) => (answer = resolve));
    server.use(
      http.post(`${f.BASE}/auth/refresh`, async () => {
        await late;
        return HttpResponse.json(f.envelope(f.session()));
      }),
    );
    const { user } = open(`/password-reset#token=${TOKEN}`);
    await user.type(await screen.findByLabelText('New password'), NEW);
    answer();
    await delay(100);
    expect(screen.getByLabelText('New password')).toHaveValue(NEW);
    await user.type(screen.getByLabelText('New password again'), NEW);
    await user.click(screen.getByRole('button', { name: 'Set password' }));
    await heading('Password set');
    expect(calls.map((c) => c.body)).toEqual([{ token: TOKEN, newPassword: NEW }]);
  });

  it('without a token asks for the whole link', async () => {
    renderAt('/password-reset', { role: null });
    expect(await screen.findByRole('alert')).toHaveTextContent('needs the whole link');
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument();
  });

  it('asks for the whole link when it was cut short', async () => {
    open('/password-reset#token=cut-short');
    expect(await screen.findByRole('alert')).toHaveTextContent('needs the whole link');
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument();
  });

  it('is never a page to come back to after a login', () => {
    expect(isInternalPath(`/password-reset#token=${TOKEN}`)).toBe(false);
  });

  it('the login page says how to get help and promises no email', async () => {
    renderAt('/login', { role: null });
    expect(await screen.findByText(/Forgot your password\?/)).toHaveTextContent(
      'CredX sends no emails about it',
    );
  });
});
