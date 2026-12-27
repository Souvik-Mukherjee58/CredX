// Register organization (G1-1), log in with organization choice (G1-2), accept invitation (token from the fragment).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { startSession } from '../api/client.js';
import * as endpoints from '../api/endpoints.js';
import { useZodForm } from '../hooks/useZodForm.js';
import {
  RegisterForm,
  registerRequest,
  LoginForm,
  loginRequest,
  AcceptForm,
  acceptRequest,
} from '../forms/auth.forms.js';
import { Button, Input, FormError } from '../components/ui.jsx';

/** Signs in with a returned session and goes to the dashboard. */
function useSignedIn() {
  const navigate = useNavigate();
  return (/** @type {{ data: unknown }} */ res) => {
    startSession(res.data);
    navigate('/');
  };
}

export function RegisterPage() {
  const signedIn = useSignedIn();
  const { field, submit, error, busy } = useZodForm(RegisterForm, {
    defaultValues: { orgName: '', slug: '', fullName: '', email: '', password: '' },
    onSubmit: async (v) => signedIn(await endpoints.auth.register(registerRequest(v))),
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Register your organization</h1>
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
  err instanceof Error &&
  'code' in err &&
  err.code === 'BUSINESS_RULE_VIOLATION' &&
  'details' in err &&
  Array.isArray(err.details) &&
  err.details.some((d) => d.path === 'organizationSlug');

export function LoginPage() {
  const signedIn = useSignedIn();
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
      <h1 className="text-xl font-semibold">Log in</h1>
      <FormError error={error} />
      <Input label="Email" type="email" autoComplete="username" {...field('email')} />
      <Input label="Password" type="password" autoComplete="current-password" {...field('password')} />
      {needsSlug && <Input label="Organization handle" {...field('organizationSlug')} />}
      <Button type="submit" disabled={busy}>
        Log in
      </Button>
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
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
  const { field, submit, error, busy } = useZodForm(AcceptForm, {
    defaultValues: { fullName: '', password: '' },
    onSubmit: async (v) => signedIn(await endpoints.auth.accept(acceptRequest(v, token))),
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Accept invitation</h1>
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
