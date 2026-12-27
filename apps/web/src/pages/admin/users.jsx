// Users and invitations (FR-IAM-05, FR-IAM-07, FR-IAM-12): invite, change role, deactivate and reactivate.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useUsers } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { useFailure } from '../../hooks/useFailure.js';
import { InviteForm, inviteRequest, RoleForm, roleRequest } from '../../forms/admin.forms.js';
import { labelOf, optionsOf } from '../../lib/labels.js';
import { useCan, useSession } from '../../session.jsx';
import { Button, Badge, PageTitle } from '../../components/ui.jsx';
import { Input, Select, FormError } from '../../components/fields.jsx';
import { PagedTable } from '../../components/lists.jsx';

const ROLE_OPTIONS = optionsOf('RoleName');

/** @param {{ member: import('../../api/endpoints.js').Member }} p */
function ManageMember({ member }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.users() });
  const failure = useFailure();
  const role = useZodForm(RoleForm, {
    defaultValues: { role: member.role },
    failure,
    onSubmit: async (v) => {
      await endpoints.users.changeRole(member.userId, member.version, roleRequest(v));
    },
    onSaved: refresh,
  });
  const status = useAction(
    async (/** @type {'deactivate' | 'reactivate'} */ verb) => {
      await endpoints.users.setStatus(member.userId, verb, member.version);
      await refresh();
    },
    {
      confirm: (verb) =>
        verb === 'deactivate'
          ? `Deactivate ${member.fullName}? They are logged out everywhere and their open cases go back to the queue.`
          : null,
      failure,
    },
  );
  if (member.status !== 'ACTIVE')
    return (
      <span className="flex flex-col gap-1">
        <FormError error={failure.error} onReload={() => refresh().then(failure.clear)} />
        <Button variant="secondary" disabled={status.busy} onClick={() => status.run('reactivate')}>
          Reactivate {member.fullName}
        </Button>
      </span>
    );
  return (
    <form onSubmit={role.submit} noValidate className="flex flex-wrap items-end gap-2">
      <FormError error={failure.error} onReload={() => refresh().then(failure.clear)} />
      <Select label={`New role for ${member.fullName}`} options={ROLE_OPTIONS} {...role.field('role')} />
      <Button type="submit" variant="secondary" disabled={role.busy}>
        Change role
      </Button>
      <Button type="button" variant="danger" disabled={status.busy} onClick={() => status.run('deactivate')}>
        Deactivate
      </Button>
    </form>
  );
}

function InvitePanel() {
  const [invited, setInvited] = useState({ email: '', link: '' });
  const { field, submit, error, busy } = useZodForm(InviteForm, {
    defaultValues: { email: '', role: 'CREDIT_ANALYST' },
    onSubmit: (v) => {
      setInvited({ email: '', link: '' }); // the last person's link must not be sent to this one
      return endpoints.users.invite(inviteRequest(v));
    },
    onSaved: ({ data }) => setInvited({ email: data.email, link: data.acceptUrl }),
  });
  return (
    <>
      <form onSubmit={submit} noValidate className="mb-4 flex flex-wrap items-end gap-2">
        <Input label="Email to invite" type="email" {...field('email')} />
        <Select label="Role" options={ROLE_OPTIONS} {...field('role')} />
        <Button type="submit" disabled={busy}>
          Invite
        </Button>
      </form>
      <FormError error={error} />
      {invited.link && (
        <p role="status" className="mb-4 break-all rounded bg-green-50 p-3 text-sm">
          Share this one-time link with {invited.email}: <code>{invited.link}</code>
        </p>
      )}
    </>
  );
}

export function UsersPage() {
  const can = useCan();
  const { session } = useSession();
  const pages = useCursorPages();
  const users = useUsers(pages.cursor);
  /** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').Member>[]} */
  const columns = [
    { key: 'fullName', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'role', label: 'Role', render: (u) => labelOf('RoleName', u.role) },
    { key: 'status', label: 'Status', render: (u) => <Badge of="MemberStatus" value={u.status} /> },
    {
      key: 'manage',
      label: 'Manage',
      render: (u) =>
        can('users:manage') && u.userId !== session?.user.id ? (
          <ManageMember key={u.version} member={u} />
        ) : null,
    },
  ];
  return (
    <section>
      <PageTitle>Users</PageTitle>
      {can('users:invite') && <InvitePanel />}
      <PagedTable caption="Members" columns={columns} result={users} pages={pages} rowKey={(u) => u.userId} />
    </section>
  );
}
