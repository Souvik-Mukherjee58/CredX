// Organization settings, users and invitations, loan products (FR-ORG-02, FR-IAM-05, FR-IAM-07, FR-PRD-01).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { useSubmit } from '../lib/forms.js';
import { rupeesToMinor, percentToRate, rateToPercent } from '../lib/money.js';
import { useCan, useSession } from '../session.jsx';
import { Button, Input, Select, Table, Badge, MoneyText, FormError, PageTitle } from '../components/ui.jsx';

const ROLES = [
  'CREDIT_ANALYST',
  'UNDERWRITER',
  'SENIOR_UNDERWRITER',
  'AUDITOR',
  'RISK_MANAGER',
  'ORG_ADMIN',
  'ORG_OWNER',
].map((r) => ({ value: r, label: r }));

export function OrganizationPage() {
  const can = useCan();
  const qc = useQueryClient();
  const org = useQuery({ queryKey: ['org'], queryFn: () => api('/organizations/current') });
  const save = useSubmit(async (v) => {
    await api('/organizations/current', {
      method: 'PATCH',
      ifMatch: org.data.data.version,
      body: { name: v.name, ...(v.legalName ? { legalName: v.legalName } : {}) },
    });
    qc.invalidateQueries({ queryKey: ['org'] });
  });
  const o = org.data?.data;
  if (!o) return <FormError error={org.error} />;
  return (
    <form onSubmit={save.onSubmit} className="flex max-w-lg flex-col gap-4">
      <PageTitle>Organization</PageTitle>
      <FormError error={save.error} />
      <Input label="Display name" name="name" defaultValue={o.name} disabled={!can('org:update')} />
      <Input
        label="Legal name"
        name="legalName"
        defaultValue={o.legalName ?? ''}
        disabled={!can('org:update')}
      />
      <p className="text-sm">
        Currency {o.currency}, time zone {o.timeZone}
        {o.financialSettingsLocked ? ' (locked: an application exists)' : ''}.
      </p>
      {can('org:update') && (
        <Button type="submit" disabled={save.busy}>
          Save
        </Button>
      )}
    </form>
  );
}

export function UsersPage() {
  const can = useCan();
  const { session } = useSession();
  const qc = useQueryClient();
  const [link, setLink] = useState(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api('/users?limit=100') });
  const invite = useSubmit(async (v) => {
    const res = await api('/auth/invitations', { method: 'POST', body: { email: v.email, role: v.role } });
    setLink(res.data.acceptUrl);
  });
  const manage = useSubmit(async (v) => {
    const member = users.data.data.find((u) => u.userId === v.userId);
    if (v.op === 'deactivate')
      await api(`/users/${v.userId}/deactivate`, { method: 'POST', ifMatch: member.version });
    else
      await api(`/users/${v.userId}/role`, {
        method: 'PATCH',
        ifMatch: member.version,
        body: { role: v.role },
      });
    qc.invalidateQueries({ queryKey: ['users'] });
  });
  const columns = [
    { key: 'fullName', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'role', label: 'Role' },
    { key: 'status', label: 'Status', render: (u) => <Badge value={u.status} /> },
    {
      key: 'manage',
      label: 'Manage',
      render: (u) =>
        can('users:manage') && u.userId !== session.user.id && u.status === 'ACTIVE' ? (
          <form onSubmit={manage.onSubmit} className="flex items-end gap-2">
            <input type="hidden" name="userId" value={u.userId} />
            <Select label={`New role for ${u.fullName}`} name="role" defaultValue={u.role} options={ROLES} />
            <Button type="submit" name="op" value="role" variant="secondary">
              Change role
            </Button>
            <Button type="submit" name="op" value="deactivate" variant="danger">
              Deactivate
            </Button>
          </form>
        ) : null,
    },
  ];
  return (
    <section>
      <PageTitle>Users</PageTitle>
      {can('users:invite') && (
        <form onSubmit={invite.onSubmit} className="mb-4 flex flex-wrap items-end gap-2">
          <Input label="Email to invite" name="email" type="email" required />
          <Select label="Role" name="role" options={ROLES} />
          <Button type="submit" disabled={invite.busy}>
            Invite
          </Button>
        </form>
      )}
      {link && (
        <p role="status" className="mb-4 break-all rounded bg-green-50 p-3 text-sm">
          Share this one-time link with the invitee: <code>{link}</code>
        </p>
      )}
      <FormError error={invite.error ?? manage.error ?? users.error} />
      <Table caption="Members" columns={columns} rows={users.data?.data ?? []} rowKey={(u) => u.userId} />
    </section>
  );
}

function productBody(v) {
  const min = rupeesToMinor(v.minAmount);
  const max = rupeesToMinor(v.maxAmount);
  const minRate = percentToRate(v.minRate);
  const maxRate = percentToRate(v.maxRate);
  if (!min || !max || !minRate || !maxRate)
    throw new Error('Enter amounts in rupees and rates as percentages, for example 14.5.');
  return {
    code: v.code.toUpperCase(),
    name: v.name,
    minAmount: { amountMinor: min, currency: 'INR' },
    maxAmount: { amountMinor: max, currency: 'INR' },
    minTenureMonths: Number.parseInt(v.minTenure, 10),
    maxTenureMonths: Number.parseInt(v.maxTenure, 10),
    minAnnualRate: minRate,
    maxAnnualRate: maxRate,
    eligibleBorrowerTypes: ['INDIVIDUAL'],
  };
}

export function ProductsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ['products'], queryFn: () => api('/loan-products?limit=100') });
  const create = useSubmit(async (v) => {
    await api('/loan-products', { method: 'POST', body: productBody(v) });
    qc.invalidateQueries({ queryKey: ['products'] });
  });
  return (
    <section>
      <PageTitle>Loan products</PageTitle>
      {can('products:manage') && (
        <form
          onSubmit={create.onSubmit}
          className="mb-6 grid max-w-3xl grid-cols-2 gap-3 rounded bg-white p-4"
        >
          <Input label="Code" name="code" required pattern="[A-Za-z0-9_-]{2,32}" />
          <Input label="Name" name="name" required />
          <Input label="Minimum amount (₹)" name="minAmount" required />
          <Input label="Maximum amount (₹)" name="maxAmount" required />
          <Input label="Minimum tenure (months)" name="minTenure" type="number" min="1" required />
          <Input label="Maximum tenure (months)" name="maxTenure" type="number" min="1" required />
          <Input label="Minimum annual rate (%)" name="minRate" required />
          <Input label="Maximum annual rate (%)" name="maxRate" required />
          <div className="col-span-2">
            <FormError error={create.error} />
            <Button type="submit" disabled={create.busy}>
              Create product
            </Button>
          </div>
        </form>
      )}
      <Table
        caption="Loan products"
        columns={[
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Name' },
          {
            key: 'range',
            label: 'Amount range',
            render: (p) => (
              <span>
                <MoneyText value={p.minAmount} /> to <MoneyText value={p.maxAmount} />
              </span>
            ),
          },
          {
            key: 'rate',
            label: 'Rate',
            render: (p) => `${rateToPercent(p.minAnnualRate)}% to ${rateToPercent(p.maxAnnualRate)}%`,
          },
          { key: 'status', label: 'Status', render: (p) => <Badge value={p.status} /> },
        ]}
        rows={products.data?.data ?? []}
        rowKey={(p) => p.id}
      />
    </section>
  );
}
