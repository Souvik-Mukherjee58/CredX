// Register organization (G1-1), log in with organization choice (G1-2), accept invitation (token from the fragment).
import { useState } from 'react';
import { useSubmit } from '../lib/forms.js';
import { Link, useNavigate } from 'react-router';
import { api, setSession } from '../api/client.js';
import { Button, Input, FormError } from '../components/ui.jsx';

export function RegisterPage() {
  const navigate = useNavigate();
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    const res = await api('/auth/register-organization', {
      method: 'POST',
      body: {
        organization: { name: v.orgName, slug: v.slug },
        owner: { fullName: v.fullName, email: v.email, password: v.password },
      },
    });
    setSession(res.data);
    navigate('/');
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Register your organization</h1>
      <FormError error={error} />
      <Input label="Organization name" name="orgName" required />
      <Input
        label="Organization handle"
        name="slug"
        required
        hint="Lower-case letters, digits and hyphens, for example acme-finance."
      />
      <Input label="Your full name" name="fullName" required autoComplete="name" />
      <Input label="Work email" name="email" type="email" required autoComplete="email" />
      <Input
        label="Password"
        name="password"
        type="password"
        required
        minLength={12}
        autoComplete="new-password"
        hint="At least 12 characters."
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

export function LoginPage() {
  const navigate = useNavigate();
  const [needsSlug, setNeedsSlug] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    try {
      const body = {
        email: v.email,
        password: v.password,
        ...(v.organizationSlug ? { organizationSlug: v.organizationSlug } : {}),
      };
      const res = await api('/auth/login', { method: 'POST', body });
      setSession(res.data);
      navigate('/');
    } catch (err) {
      if (err.code === 'BUSINESS_RULE_VIOLATION' && err.details?.some((d) => d.path === 'organizationSlug'))
        setNeedsSlug(true);
      throw err;
    }
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Log in</h1>
      <FormError error={error} />
      <Input label="Email" name="email" type="email" required autoComplete="username" />
      <Input label="Password" name="password" type="password" required autoComplete="current-password" />
      {needsSlug && <Input label="Organization handle" name="organizationSlug" required />}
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
  const navigate = useNavigate();
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    const res = await api('/auth/invitations/accept', {
      method: 'POST',
      body: { token, password: v.password, ...(v.fullName ? { fullName: v.fullName } : {}) },
    });
    setSession(res.data);
    navigate('/');
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Accept invitation</h1>
      <FormError error={error} />
      <Input label="Full name (new accounts only)" name="fullName" autoComplete="name" />
      <Input
        label="Password"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        hint="Existing users: your current password. New users: choose one of 12 or more characters."
      />
      <Button type="submit" disabled={busy || !token}>
        Join organization
      </Button>
    </form>
  );
}
