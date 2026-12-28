// Register, log in and accept-invitation pages (G1-1, G1-2, FR-IAM-05).
import { http, HttpResponse, delay } from 'msw';
import { screen } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

describe('RegisterPage', () => {
  it('shows field errors from the shared schemas and sends nothing', async () => {
    const calls = capture('post', '/auth/register-organization');
    const { user } = renderAt('/register', { role: null });
    await heading('Register your organization');
    await user.type(screen.getByLabelText('Organization handle'), 'Bad Handle');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create organization' }));
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toHaveLength(0);
  });

  it('posts the contract body and opens the dashboard', async () => {
    const calls = capture('post', '/auth/register-organization', {
      status: 201,
      body: f.envelope(f.session()),
    });
    const { user } = renderAt('/register', { role: null });
    await heading('Register your organization');
    await user.type(screen.getByLabelText('Organization name'), 'Example Lender');
    await user.type(screen.getByLabelText('Organization handle'), 'example-lender');
    await user.type(screen.getByLabelText('Your full name'), 'Owner Example');
    await user.type(screen.getByLabelText('Work email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Create organization' }));
    await heading('Dashboard');
    expect(calls[0].body).toEqual({
      organization: {
        name: 'Example Lender',
        slug: 'example-lender',
        currency: 'INR',
        timeZone: 'Asia/Kolkata',
      },
      owner: {
        fullName: 'Owner Example',
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple',
      },
    });
  });
});

describe('LoginPage', () => {
  it('asks for the organization handle when the user belongs to several, then signs in', async () => {
    const calls = capture('post', '/auth/login', {
      status: 422,
      body: f.apiError('BUSINESS_RULE_VIOLATION', 'organizationSlug is required.', [
        { path: 'organizationSlug', message: 'required' },
      ]),
    });
    const { user } = renderAt('/login', { role: null });
    await heading('Log in');
    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    const handle = await screen.findByLabelText('Organization handle');
    expect(calls[0].body).toEqual({ email: 'owner@example.com', password: 'correct-horse-battery-staple' });
    const ok = capture('post', '/auth/login', { body: f.envelope(f.session()) });
    await user.type(handle, 'example-lender');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    await heading('Dashboard');
    expect(ok[0].body).toMatchObject({ organizationSlug: 'example-lender' });
  });

  it('shows the API error message for wrong credentials', async () => {
    capture('post', '/auth/login', {
      status: 401,
      body: f.apiError('UNAUTHENTICATED', 'Authentication failed.'),
    });
    const { user } = renderAt('/login', { role: null });
    await heading('Log in');
    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Authentication failed.')).toBeInTheDocument();
  });

  it('a signed-out visit to an app page goes to the login page', async () => {
    renderAt('/borrowers', { role: null });
    await heading('Log in');
  });
});

describe('AcceptInvitationPage', () => {
  it('sends the token from the URL fragment with the password', async () => {
    window.location.hash = '#token=abcdefghijklmnopqrstuvwxyz0123456789ABCD';
    const calls = capture('post', '/auth/invitations/accept', {
      status: 201,
      body: f.envelope(f.session('CREDIT_ANALYST')),
    });
    const { user } = renderAt('/invitations/accept', { role: null });
    await heading('Accept invitation');
    await user.type(screen.getByLabelText('Full name (new accounts only)'), 'Ravi Example');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple');
    await user.click(screen.getByRole('button', { name: 'Join organization' }));
    await heading('Dashboard');
    expect(calls[0].body).toEqual({
      token: 'abcdefghijklmnopqrstuvwxyz0123456789ABCD',
      password: 'correct-horse-battery-staple',
      fullName: 'Ravi Example',
    });
  });

  it('keeps what is typed when the browser turns out to have a session in another organization', async () => {
    let answer;
    const late = new Promise((resolve) => (answer = resolve));
    server.use(
      http.post(`${f.BASE}/auth/refresh`, async () => {
        await late;
        return HttpResponse.json(f.envelope(f.session()));
      }),
    );
    window.location.hash = '#token=abcdefghijklmnopqrstuvwxyz0123456789ABCD';
    const { user } = renderAt('/invitations/accept');
    await user.type(await screen.findByLabelText('Password'), 'correct-horse-battery');
    answer();
    await delay(100);
    expect(screen.getByLabelText('Password')).toHaveValue('correct-horse-battery');
    window.location.hash = '';
  });

  it.each(['', '#token=cut-short'])('asks for the whole link when it was opened with "%s"', async (hash) => {
    window.location.hash = hash;
    renderAt('/invitations/accept', { role: null });
    expect(await screen.findByRole('alert')).toHaveTextContent('needs the whole link');
    expect(screen.getByRole('button', { name: 'Join organization' })).toBeDisabled();
    window.location.hash = '';
  });

  it('cannot be submitted without a token', async () => {
    renderAt('/invitations/accept', { role: null });
    await heading('Accept invitation');
    expect(screen.getByRole('button', { name: 'Join organization' })).toBeDisabled();
  });
});
