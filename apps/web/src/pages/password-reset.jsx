// Setting a new password with the link an operator created (FR-IAM-10). The token arrives in the URL fragment, which
// browsers do not send to servers, and leaves the address bar before anything else happens.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import * as endpoints from '../api/endpoints.js';
import { useZodForm } from '../hooks/useZodForm.js';
import { ResetForm, resetRequest } from '../forms/auth.forms.js';
import { Button, PageTitle } from '../components/ui.jsx';
import { Input, FormError } from '../components/fields.jsx';

/** The token of the link this page was opened with, kept in memory only. */
function useTokenFromLink() {
  const { hash, pathname } = useLocation();
  const navigate = useNavigate();
  const [token, setToken] = useState(tokenIn(hash));
  useEffect(() => {
    if (!hash) return;
    setToken(tokenIn(hash)); // also when another link is opened in this tab
    navigate(pathname, { replace: true });
  }, [hash, pathname, navigate]);
  return token;
}

/** @param {string} hash */
const tokenIn = (hash) => new URLSearchParams(hash.slice(1)).get('token') ?? '';

const EMPTY = { newPassword: '', repeated: '' };

export function PasswordResetPage() {
  const token = useTokenFromLink();
  const [done, setDone] = useState(false);
  const { field, submit, error, busy } = useZodForm(ResetForm, {
    defaultValues: EMPTY,
    keepsText: false,
    onSubmit: async (v) => {
      await endpoints.auth.resetPassword(resetRequest(v, token));
    },
    afterSave: () => EMPTY,
    onSaved: () => setDone(true),
  });
  if (done)
    return (
      <section className="flex flex-col gap-4">
        <PageTitle>Password set</PageTitle>
        <p role="status">Your new password is set, and you are logged out on every device.</p>
        <LogInLink />
      </section>
    );
  if (!token)
    return (
      <section className="flex flex-col gap-4">
        <PageTitle>Set a new password</PageTitle>
        <p role="alert">
          This page needs the whole link you were given. Open the link again, or ask for a new one.
        </p>
        <LogInLink />
      </section>
    );
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <PageTitle>Set a new password</PageTitle>
      <FormError error={error} />
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters."
        {...field('newPassword')}
      />
      <Input label="New password again" type="password" autoComplete="new-password" {...field('repeated')} />
      <Button type="submit" disabled={busy}>
        Set password
      </Button>
      <LogInLink />
    </form>
  );
}

function LogInLink() {
  return (
    <p className="text-sm">
      <Link className="text-blue-800 underline" to="/login">
        Go to the login page
      </Link>
    </p>
  );
}
