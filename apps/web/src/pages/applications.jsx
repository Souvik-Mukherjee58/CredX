// Applications: list, create (G1-4), detail with history and allowed actions (G1-5, G1-7), edit DRAFT (G1-6).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { useSubmit } from '../lib/forms.js';
import { rupeesToMinor, minorToRupees } from '../lib/money.js';
import { useCan } from '../session.jsx';
import { Button, Input, Select, Table, Badge, MoneyText, FormError, PageTitle } from '../components/ui.jsx';

const STATUSES = ['', 'DRAFT', 'SUBMITTED', 'WITHDRAWN'].map((s) => ({
  value: s,
  label: s || 'All statuses',
}));

export function ApplicationsPage() {
  const can = useCan();
  const [status, setStatus] = useState('');
  const list = useQuery({
    queryKey: ['applications', status],
    queryFn: () => api(`/loan-applications${status ? `?status=${status}` : ''}`),
  });
  return (
    <section>
      <PageTitle
        actions={
          can('applications:write') && (
            <Link className="rounded bg-blue-700 px-4 py-2 text-sm text-white" to="/applications/new">
              New application
            </Link>
          )
        }
      >
        Applications
      </PageTitle>
      <div className="mb-4 max-w-xs">
        <Select
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={STATUSES}
        />
      </div>
      <FormError error={list.error} />
      <Table
        caption="Applications"
        columns={[
          {
            key: 'referenceNo',
            label: 'Reference',
            render: (a) => (
              <Link className="text-blue-800 underline" to={`/applications/${a.id}`}>
                {a.referenceNo}
              </Link>
            ),
          },
          { key: 'status', label: 'Status', render: (a) => <Badge value={a.status} /> },
          { key: 'amount', label: 'Amount', render: (a) => <MoneyText value={a.amount} /> },
          { key: 'tenureMonths', label: 'Tenure (months)' },
        ]}
        rows={list.data?.data ?? []}
        rowKey={(a) => a.id}
      />
    </section>
  );
}

function applicationBody(v) {
  const amount = v.amount ? rupeesToMinor(v.amount) : undefined;
  if (v.amount && !amount) throw new Error('Amount must be a rupee amount such as 500000 or 5,00,000.');
  return {
    ...(v.borrowerId ? { borrowerId: v.borrowerId } : {}),
    ...(v.productId ? { productId: v.productId } : {}),
    ...(amount ? { amount: { amountMinor: amount, currency: 'INR' } } : {}),
    ...(v.tenureMonths ? { tenureMonths: Number.parseInt(v.tenureMonths, 10) } : {}),
    ...(v.purpose ? { purpose: v.purpose } : {}),
  };
}

function useOptions() {
  const products = useQuery({
    queryKey: ['products', 'ACTIVE'],
    queryFn: () => api('/loan-products?status=ACTIVE&limit=100'),
  });
  const borrowers = useQuery({ queryKey: ['borrowers', 'all'], queryFn: () => api('/borrowers?limit=100') });
  return {
    products: (products.data?.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
    borrowers: (borrowers.data?.data ?? []).map((b) => ({
      value: b.id,
      label: `${b.fullName} (${b.panMasked})`,
    })),
  };
}

export function ApplicationNewPage() {
  const navigate = useNavigate();
  const opts = useOptions();
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    const res = await api('/loan-applications', { method: 'POST', body: applicationBody(v) });
    navigate(`/applications/${res.data.id}`);
  });
  if (opts.products.length === 0 || opts.borrowers.length === 0) {
    return <p>Create a loan product and a borrower first.</p>;
  }
  return (
    <form onSubmit={onSubmit} className="flex max-w-lg flex-col gap-4">
      <PageTitle>New application</PageTitle>
      <FormError error={error} />
      <Select label="Borrower" name="borrowerId" options={opts.borrowers} />
      <Select label="Loan product" name="productId" options={opts.products} />
      <Input label="Amount (₹)" name="amount" required inputMode="decimal" />
      <Input label="Tenure (months)" name="tenureMonths" type="number" min="1" required />
      <Input label="Purpose" name="purpose" required maxLength={500} />
      <Button type="submit" disabled={busy}>
        Create application
      </Button>
    </form>
  );
}

function ActionsPanel({ app }) {
  const qc = useQueryClient();
  const can = useCan();
  const act = useSubmit(async (v) => {
    await api(`/loan-applications/${app.id}/actions/${v.verb}`, {
      method: 'POST',
      ifMatch: app.version,
      body: v.reason ? { reason: v.reason } : {},
    });
    qc.invalidateQueries({ queryKey: ['application', app.id] });
  });
  if (!can('applications:submit') || app.allowedActions.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-3">
      <FormError error={act.error} />
      {app.allowedActions.includes('submit') && (
        <form onSubmit={act.onSubmit}>
          <input type="hidden" name="verb" value="submit" />
          <Button type="submit" disabled={act.busy}>
            Submit application
          </Button>
        </form>
      )}
      {app.allowedActions.includes('withdraw') && (
        <form onSubmit={act.onSubmit} className="flex items-end gap-2">
          <input type="hidden" name="verb" value="withdraw" />
          <Input label="Reason for withdrawal" name="reason" required />
          <Button type="submit" variant="danger" disabled={act.busy}>
            Withdraw
          </Button>
        </form>
      )}
    </div>
  );
}

export function ApplicationDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const app = useQuery({ queryKey: ['application', id], queryFn: () => api(`/loan-applications/${id}`) });
  const history = useQuery({
    queryKey: ['application', id, 'history', app.data?.data?.version],
    queryFn: () => api(`/loan-applications/${id}/history?limit=100`),
    enabled: Boolean(app.data),
  });
  if (app.error) return <FormError error={app.error} />;
  const a = app.data?.data;
  if (!a) return <p>Loading…</p>;
  return (
    <section>
      <PageTitle
        actions={
          a.status === 'DRAFT' &&
          can('applications:write') && (
            <Link
              className="rounded border border-slate-400 px-4 py-2 text-sm"
              to={`/applications/${id}/edit`}
            >
              Edit
            </Link>
          )
        }
      >
        Application {a.referenceNo}
      </PageTitle>
      <dl className="grid max-w-xl grid-cols-2 gap-2 rounded bg-white p-4">
        <dt className="font-medium">Status</dt>
        <dd>
          <Badge value={a.status} />
        </dd>
        <dt className="font-medium">Amount</dt>
        <dd>
          <MoneyText value={a.amount} />
        </dd>
        <dt className="font-medium">Tenure</dt>
        <dd>{a.tenureMonths} months</dd>
        <dt className="font-medium">Purpose</dt>
        <dd>{a.purpose}</dd>
        <dt className="font-medium">Borrower</dt>
        <dd>
          <Link className="text-blue-800 underline" to={`/borrowers/${a.borrowerId}`}>
            View borrower
          </Link>
        </dd>
      </dl>
      <ActionsPanel app={a} />
      <h2 className="mb-2 mt-8 text-lg font-semibold">History</h2>
      <Table
        caption="State history"
        columns={[
          { key: 'at', label: 'When', render: (h) => new Date(h.at).toLocaleString('en-IN') },
          { key: 'action', label: 'Action' },
          { key: 'toStatus', label: 'New status', render: (h) => <Badge value={h.toStatus} /> },
          { key: 'reason', label: 'Reason', render: (h) => h.reason ?? '-' },
        ]}
        rows={history.data?.data ?? []}
        rowKey={(h) => h.id}
      />
    </section>
  );
}

export function ApplicationEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const app = useQuery({ queryKey: ['application', id], queryFn: () => api(`/loan-applications/${id}`) });
  const a = app.data?.data;
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    await api(`/loan-applications/${id}`, { method: 'PATCH', ifMatch: a.version, body: applicationBody(v) });
    navigate(`/applications/${id}`);
  });
  if (!a) return <FormError error={app.error} />;
  return (
    <form onSubmit={onSubmit} className="flex max-w-lg flex-col gap-4">
      <PageTitle>Edit application {a.referenceNo}</PageTitle>
      <FormError error={error} />
      <Input
        label="Amount (₹)"
        name="amount"
        defaultValue={minorToRupees(a.amount.amountMinor)}
        inputMode="decimal"
      />
      <Input
        label="Tenure (months)"
        name="tenureMonths"
        type="number"
        min="1"
        defaultValue={a.tenureMonths}
      />
      <Input label="Purpose" name="purpose" defaultValue={a.purpose} maxLength={500} />
      <Button type="submit" disabled={busy}>
        Save changes
      </Button>
    </form>
  );
}
