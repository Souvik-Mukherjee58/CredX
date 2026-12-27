// Users and invitations (FR-IAM-05, FR-IAM-07, FR-IAM-12): invite, change role, deactivate and reactivate.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useUsers } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { usePanel } from '../../hooks/usePanel.js';
import { InviteForm, inviteRequest, RoleForm, roleRequest } from '../../forms/admin.forms.js';
import { showSavedInLists } from '../../hooks/saved.js';
import { labelOf, optionsOf } from '../../lib/labels.js';
import { useCan, useSession } from '../../session.jsx';
import { Button, Badge, PageTitle } from '../../components/ui.jsx';
import { Input, Select, FormError } from '../../components/fields.jsx';
import { PagedTable } from '../../components/lists.jsx';

const ROLE_OPTIONS = optionsOf('RoleName');

/** @param {{ member: import('../../api/endpoints.js').Member, panel: import('../../hooks/usePanel.js').Panel }} p */
function ManageMember({ member, panel }) {
  const qc = useQueryClient();
  /** Without waiting for the read after it: the change is made. @param {import('../../api/endpoints.js').One<import('../../api/endpoints.js').Member>} saved */
  const showSaved = ({ data }) => {
    showSavedInLists(qc, keys.users(), data, (m) => m.userId);
    void qc.invalidateQueries({ queryKey: keys.users() });
  };
  const role = useZodForm(RoleForm, {
    defaultValues: { role: member.role },
    panel,
    onSubmit: (v) => endpoints.users.changeRole(member.userId, member.version, roleRequest(v)),
    onSaved: showSaved,
  });
  const status = useAction(
    async (/** @type {'deactivate' | 'reactivate'} */ verb) => {
      showSaved(await endpoints.users.setStatus(member.userId, verb, member.version));
    },
    {
      confirm: (verb) =>
        verb === 'deactivate'
          ? `Deactivate ${member.fullName}? They are logged out everywhere and their open cases go back to the queue.`
          : null,
      panel,
    },
  );
  if (member.status !== 'ACTIVE')
    return (
      <Button variant="secondary" disabled={status.busy} onClick={() => status.run('reactivate')}>
        Reactivate {member.fullName}
      </Button>
    );
  return (
    <form onSubmit={role.submit} noValidate className="flex flex-wrap items-end gap-2">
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
  const qc = useQueryClient();
  // Of the page, not of a row: an answer may come when the list shows other members.
  const panel = usePanel();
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
          <ManageMember key={u.version} member={u} panel={panel} />
        ) : null,
    },
  ];
  return (
    <section>
      <PageTitle>Users</PageTitle>
      {can('users:invite') && <InvitePanel />}
      <FormError
        error={panel.error}
        onReload={() => qc.invalidateQueries({ queryKey: keys.users() }).then(panel.clear)}
      />
      <PagedTable caption="Members" columns={columns} result={users} pages={pages} rowKey={(u) => u.userId} />
    </section>
  );
}
