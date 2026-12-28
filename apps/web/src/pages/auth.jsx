// Register organization (G1-1), log in with organization choice (G1-2), accept invitation (token from the fragment).
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { startSession } from '../api/client.js';
import { problemOf } from '../lib/problem.js';
import { returnPathFor } from '../lib/return-path.js';
import { useSession } from '../session.jsx';
import * as endpoints from '../api/endpoints.js';
import { useZodForm } from '../hooks/useZodForm.js';
import {
  RegisterForm,
  registerRequest,
  LoginForm,
  loginRequest,
  AcceptForm,
  acceptRequest,
  linkToken,
} from '../forms/auth.forms.js';
import { Button, PageTitle } from '../components/ui.jsx';
import { Input, FormError } from '../components/fields.jsx';

/** Signs in with a returned session and goes to the page this user first asked for, or the dashboard. */
function useSignedIn() {
  const navigate = useNavigate();
  const { state } = useLocation();
  return (/** @type {import('../api/endpoints.js').One<import('../api/endpoints.js').Session>} */ res) => {
    startSession(res.data);
    navigate(returnPathFor(state, res.data.user.id), { replace: true });
  };
}

export function RegisterPage() {
  const signedIn = useSignedIn();
  const { field, submit, error, busy } = useZodForm(RegisterForm, {
    defaultValues: { orgName: '', slug: '', fullName: '', email: '', password: '' },
    apiFields: { 'organization.name': 'orgName', 'organization.slug': 'slug' },
    onSubmit: async (v) => signedIn(await endpoints.auth.register(registerRequest(v))),
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <PageTitle>Register your organization</PageTitle>
      <FormError error={error} />
      <Input label="Organization name" {...field('orgName')} />
      <Input
        label="Organization handle"
        {...field('slug')}
        hint="Lower-case letters, digits and hyphens, for example acme-finance."
      />
      <Input label="Your full name" autoComplete="name" {...field('fullName')} />
      <Input label="Work email" type="email" autoComplete="email" {...field('email')} />
      <Input
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters."
        {...field('password')}
      />
      <Button type="submit" disabled={busy}>
        Create organization
      </Button>
      <p className="text-sm">
        Already registered?{' '}
        <Link className="text-blue-800 underline" to="/login">
          Log in
        </Link>
      </p>
    </form>
  );
}

/** @param {unknown} err */
const needsOrganization = (err) =>
  problemOf(err).code === 'BUSINESS_RULE_VIOLATION' &&
  problemOf(err).details.some((d) => d.path === 'organizationSlug');

/** What the person must know when they did not log out themselves. @type {Partial<Record<import('../api/client.js').EndReason, string>>} */
const ENDED = {
  expired:
    'Your session has ended. Log in again to go back to your page. What you had typed there was not saved: enter it again.',
  'logout-unconfirmed':
    'You are logged out on this page, but the server did not confirm it. Your session may still be open in this browser. On a shared computer, log in and log out again.',
};

export function LoginPage() {
  const signedIn = useSignedIn();
  const { endedBy } = useSession();
  const [needsSlug, setNeedsSlug] = useState(false);
  const { field, submit, error, busy } = useZodForm(LoginForm, {
    defaultValues: { email: '', password: '', organizationSlug: '' },
    onSubmit: async (v) => {
      try {
        signedIn(await endpoints.auth.login(loginRequest(v)));
      } catch (err) {
        if (needsOrganization(err)) setNeedsSlug(true);
        throw err;
      }
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <PageTitle>Log in</PageTitle>
      {endedBy && ENDED[endedBy] && (
        <p role="alert" className="rounded border border-amber-700 bg-amber-50 p-3 text-sm text-amber-950">
          {ENDED[endedBy]}
        </p>
      )}
      <FormError error={error} />
      <Input label="Email" type="email" autoComplete="username" {...field('email')} />
      <Input label="Password" type="password" autoComplete="current-password" {...field('password')} />
      {needsSlug && <Input label="Organization handle" {...field('organizationSlug')} />}
      <Button type="submit" disabled={busy}>
        Log in
      </Button>
      <p className="text-sm">
        Forgot your password? CredX sends no emails about it. Ask the people who run CredX for your
        organization: they check who you are and give you a link that sets a new one.
      </p>
      <p className="text-sm">
        New lender?{' '}
        <Link className="text-blue-800 underline" to="/register">
          Register an organization
        </Link>
      </p>
    </form>
  );
}

export function AcceptInvitationPage() {
  const signedIn = useSignedIn();
  const token = linkToken(window.location.hash);
  const { field, submit, error, busy } = useZodForm(AcceptForm, {
    defaultValues: { fullName: '', password: '' },
    onSubmit: async (v) => signedIn(await endpoints.auth.accept(acceptRequest(v, token))),
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <PageTitle>Accept invitation</PageTitle>
      {!token && (
        <p role="alert">
          This page needs the whole link you were given. Open the link again, or ask for a new invitation.
        </p>
      )}
      <FormError error={error} />
      <Input label="Full name (new accounts only)" autoComplete="name" {...field('fullName')} />
      <Input
        label="Password"
        type="password"
        autoComplete="current-password"
        hint="Existing users: your current password. New users: choose one of 12 or more characters."
        {...field('password')}
      />
      <Button type="submit" disabled={busy || !token}>
        Join organization
      </Button>
    </form>
  );
}
