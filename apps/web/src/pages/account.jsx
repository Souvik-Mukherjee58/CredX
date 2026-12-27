// The signed-in person's own account: password change, and logging out of every device (FR-IAM-06, NFR-SEC-03).
import { useState } from 'react';
import { logoutEverywhere } from '../api/client.js';
import * as endpoints from '../api/endpoints.js';
import { useAction } from '../hooks/useAction.js';
import { useZodForm } from '../hooks/useZodForm.js';
import { PasswordForm, passwordRequest } from '../forms/auth.forms.js';
import { Button, PageTitle } from '../components/ui.jsx';
import { Input, FormError } from '../components/fields.jsx';

const EMPTY = { currentPassword: '', newPassword: '', repeated: '' };

function PasswordPanel() {
  const [changed, setChanged] = useState(false);
  const { field, submit, error, busy } = useZodForm(PasswordForm, {
    defaultValues: EMPTY,
    keepsText: false,
    onSubmit: async (v) => {
      await endpoints.auth.changePassword(passwordRequest(v));
    },
    afterSave: () => EMPTY,
    onSaved: () => setChanged(true),
  });
  /** @param {import('react').FormEvent} event */
  const attempt = (event) => {
    setChanged(false); // also when the form itself refuses the next attempt
    return submit(event);
  };
  return (
    <form onSubmit={attempt} noValidate className="flex max-w-lg flex-col gap-4 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Change password</h2>
      <FormError error={error} />
      <p role="status">
        {changed && !error && 'Password changed. Your other devices are logged out within 15 minutes.'}
      </p>
      <Input
        label="Current password"
        type="password"
        autoComplete="current-password"
        {...field('currentPassword')}
      />
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters."
        {...field('newPassword')}
      />
      <Input label="New password again" type="password" autoComplete="new-password" {...field('repeated')} />
      <Button type="submit" disabled={busy}>
        Change password
      </Button>
    </form>
  );
}

function DevicesPanel() {
  const leave = useAction(logoutEverywhere, {
    confirm: () => 'Log out of all devices, including this one?',
  });
  return (
    <section
      aria-labelledby="devices-title"
      className="flex max-w-lg flex-col items-start gap-3 rounded bg-white p-4"
    >
      <h2 id="devices-title" className="text-lg font-semibold">
        All devices
      </h2>
      <p>
        Ends every session you have, in every organization. It can take up to 15 minutes on other devices.
      </p>
      <FormError error={leave.error} />
      <Button variant="danger" disabled={leave.busy} onClick={() => leave.run()}>
        Log out of all devices
      </Button>
    </section>
  );
}

export function AccountPage() {
  return (
    <section className="flex flex-col gap-6">
      <PageTitle>Your account</PageTitle>
      <PasswordPanel />
      <DevicesPanel />
    </section>
  );
}
