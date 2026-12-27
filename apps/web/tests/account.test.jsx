// The account page: password change, and "log out of all devices" that says so when it did not happen.
import { screen, waitFor, within } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { capture } from './msw.js';
import * as f from './fixtures.js';

const CURRENT = 'correct-horse-battery-staple';
const NEXT = 'another-long-secret-phrase';

/** @param {import('@testing-library/user-event').UserEvent} user @param {{ current?: string, next?: string, repeat?: string }} [v] */
async function fill(user, { current = CURRENT, next = NEXT, repeat = next } = {}) {
  await user.type(await screen.findByLabelText('Current password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.type(screen.getByLabelText('New password again'), repeat);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
}

describe('account page', () => {
  it('opens from the name in the header, for every role', async () => {
    const { user } = renderAt('/', { role: 'AUDITOR' });
    await user.click(await screen.findByRole('link', { name: /Owner Example/ }));
    expect(await heading('Your account')).toBeVisible();
  });

  it('changes the password with the CSRF header, says what happened and empties the fields', async () => {
    const calls = capture('post', '/auth/password', { status: 204 });
    const { user } = renderAt('/account');
    await fill(user);
    expect(
      await screen.findByText(/Password changed. Your other devices are logged out within 15 minutes/),
    ).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ currentPassword: CURRENT, newPassword: NEXT });
    expect(calls[0].headers.get('x-csrf')).toBe('1');
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('New password')).toHaveValue('');
  });

  it('sends nothing when the new password is short, is the current one or is not repeated', async () => {
    const calls = capture('post', '/auth/password', { status: 204 });
    const { user } = renderAt('/account');
    await fill(user, { next: 'short' });
    expect(await screen.findByLabelText('New password')).toBeInvalid();
    await user.clear(screen.getByLabelText('New password'));
    await user.clear(screen.getByLabelText('New password again'));
    await user.type(screen.getByLabelText('New password'), NEXT);
    await user.type(screen.getByLabelText('New password again'), `${NEXT}x`);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('The two new passwords differ')).toBeVisible();
    for (const label of ['New password', 'New password again']) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), CURRENT);
    }
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Choose a password you are not using now')).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('a refused current password is shown on its field and the person stays logged in', async () => {
    capture('post', '/auth/password', {
      status: 422,
      body: f.apiError('BUSINESS_RULE_VIOLATION', 'The current password was not accepted.', [
        { path: 'currentPassword', message: 'Not accepted' },
      ]),
    });
    const { user } = renderAt('/account');
    await fill(user);
    expect(await screen.findByText('The current password was not accepted.')).toBeVisible();
    expect(screen.getByLabelText('Current password')).toBeInvalid();
    expect(await heading('Your account')).toBeVisible();
  });

  it('logs out of all devices after a question, and goes to the login page', async () => {
    const calls = capture('post', '/auth/logout-all', { status: 204 });
    const { user } = renderAt('/account');
    await user.click(await screen.findByRole('button', { name: 'Log out of all devices' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(await heading('Log in')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  it('says so, and keeps the session, when logging out of all devices failed', async () => {
    capture('post', '/auth/logout-all', {
      status: 503,
      body: f.apiError('SERVICE_UNAVAILABLE', 'Try later.'),
    });
    const { user } = renderAt('/account');
    const section = await screen.findByRole('region', { name: 'All devices' });
    await user.click(within(section).getByRole('button', { name: 'Log out of all devices' }));
    await waitFor(() => expect(within(section).getByRole('alert')).toHaveTextContent('Try later.'));
    expect(await heading('Your account')).toBeVisible();
  });
});
