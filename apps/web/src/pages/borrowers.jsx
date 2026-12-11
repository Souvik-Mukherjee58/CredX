// Borrower list and search, create, detail with documents panel, edit and delete (FR-BOR-01 to 03, FR-DOC-01).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { useSubmit } from '../lib/forms.js';
import { rupeesToMinor, minorToRupees } from '../lib/money.js';
import { useCan } from '../session.jsx';
import { Button, Input, Select, Table, Badge, MoneyText, FormError, PageTitle } from '../components/ui.jsx';

const EMPLOYMENT = ['SALARIED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'OTHER'].map((v) => ({
  value: v,
  label: v.replace('_', ' '),
}));

const columns = [
  {
    key: 'fullName',
    label: 'Name',
    render: (b) => (
      <Link className="text-blue-800 underline" to={`/borrowers/${b.id}`}>
        {b.fullName}
      </Link>
    ),
  },
  { key: 'panMasked', label: 'PAN' },
  { key: 'employmentType', label: 'Employment' },
  { key: 'income', label: 'Monthly income', render: (b) => <MoneyText value={b.declaredMonthlyIncome} /> },
];

export function BorrowersPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const list = useQuery({
    queryKey: ['borrowers', q],
    queryFn: () => api(`/borrowers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });
  const search = useSubmit(async (v) => {
    const key = /^[A-Z]{5}\d{4}[A-Z]$/.test(v.exact) ? 'pan' : 'phone';
    setFound((await api('/borrowers/search', { method: 'POST', body: { [key]: v.exact } })).data);
  });
  return (
    <section>
      <PageTitle
        actions={
          can('borrowers:write') && (
            <Link className="rounded bg-blue-700 px-4 py-2 text-sm text-white" to="/borrowers/new">
              New borrower
            </Link>
          )
        }
      >
        Borrowers
      </PageTitle>
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Input label="Search by name prefix" value={q} onChange={(e) => setQ(e.target.value)} />
        <form onSubmit={search.onSubmit} className="flex items-end gap-2">
          <div className="flex-1">
            <Input label="Exact PAN or phone (+91…)" name="exact" required />
          </div>
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
      </div>
      <FormError error={search.error ?? list.error} />
      <Table
        caption="Borrowers"
        columns={columns}
        rows={found ?? list.data?.data ?? []}
        rowKey={(b) => b.id}
      />
    </section>
  );
}

const TEXT_FIELDS = ['type', 'fullName', 'dateOfBirth', 'employmentType'];

function borrowerBody(v) {
  const income = v.income ? rupeesToMinor(v.income) : undefined;
  if (v.income && !income) throw new Error('Monthly income must be an amount such as 75000 or 75,000.50');
  const body = Object.fromEntries(TEXT_FIELDS.filter((k) => v[k]).map((k) => [k, v[k]]));
  if (v.pan) body.pan = v.pan.toUpperCase();
  if (v.phone) body.phone = v.phone.replace(/\s/g, '');
  if (income) body.declaredMonthlyIncome = { amountMinor: income, currency: 'INR' };
  return body;
}

export function BorrowerNewPage() {
  const navigate = useNavigate();
  const { error, busy, onSubmit } = useSubmit(async (v) => {
    const res = await api('/borrowers', { method: 'POST', body: borrowerBody({ ...v, type: 'INDIVIDUAL' }) });
    navigate(`/borrowers/${res.data.id}`);
  });
  return (
    <form onSubmit={onSubmit} className="flex max-w-lg flex-col gap-4">
      <PageTitle>New borrower</PageTitle>
      <FormError error={error} />
      <Input label="Full name" name="fullName" required />
      <Input label="Date of birth" name="dateOfBirth" type="date" required />
      <Input
        label="PAN"
        name="pan"
        required
        pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]"
        hint="Ten characters, for example ABCDE1234F."
      />
      <Input label="Mobile phone" name="phone" hint="E.164, for example +919000000000." />
      <Select label="Employment" name="employmentType" options={EMPLOYMENT} />
      <Input label="Declared monthly income (₹)" name="income" inputMode="decimal" />
      <Button type="submit" disabled={busy}>
        Create borrower
      </Button>
    </form>
  );
}

function DocumentsPanel({ borrowerId }) {
  const can = useCan();
  const qc = useQueryClient();
  const docs = useQuery({
    queryKey: ['documents', borrowerId],
    queryFn: () => api(`/borrowers/${borrowerId}/documents`),
  });
  const upload = useSubmit(async () => {
    const input = document.getElementById('document-file');
    const form = new FormData();
    form.append('file', input.files[0]);
    await api(`/borrowers/${borrowerId}/documents`, { method: 'POST', form });
    input.value = '';
    qc.invalidateQueries({ queryKey: ['documents', borrowerId] });
  });
  const download = async (doc) => {
    const res = await api(`/documents/${doc.id}/content`, { raw: true });
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: doc.originalFilename }).click();
    URL.revokeObjectURL(url);
  };
  const cols = [
    { key: 'originalFilename', label: 'File' },
    { key: 'status', label: 'Status', render: (d) => <Badge value={d.status} /> },
    { key: 'sizeBytes', label: 'Size (bytes)' },
    {
      key: 'dl',
      label: 'Download',
      render: (d) => (
        <Button variant="secondary" onClick={() => download(d)}>
          Download
        </Button>
      ),
    },
  ];
  return (
    <section aria-labelledby="docs-title" className="mt-8">
      <h2 id="docs-title" className="mb-2 text-lg font-semibold">
        Documents
      </h2>
      {can('documents:write') && (
        <form onSubmit={upload.onSubmit} className="mb-4 flex items-end gap-2">
          <Input
            id="document-file"
            label="Statement (PDF or CSV, up to 20 MB)"
            type="file"
            accept=".pdf,.csv"
            required
          />
          <Button type="submit" disabled={upload.busy}>
            Upload
          </Button>
        </form>
      )}
      <FormError error={upload.error ?? docs.error} />
      <Table caption="Documents" columns={cols} rows={docs.data?.data ?? []} rowKey={(d) => d.id} />
    </section>
  );
}

function BorrowerFacts({ d }) {
  return (
    <dl className="grid max-w-xl grid-cols-2 gap-2 rounded bg-white p-4">
      <dt className="font-medium">PAN</dt>
      <dd>{d.pan ?? d.panMasked}</dd>
      <dt className="font-medium">Phone</dt>
      <dd>{d.phone ?? d.phoneMasked ?? '-'}</dd>
      <dt className="font-medium">Date of birth</dt>
      <dd>{d.dateOfBirth}</dd>
      <dt className="font-medium">Employment</dt>
      <dd>{d.employmentType}</dd>
      <dt className="font-medium">Monthly income</dt>
      <dd>
        <MoneyText value={d.declaredMonthlyIncome} />
      </dd>
    </dl>
  );
}

export function BorrowerDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const [unmask, setUnmask] = useState(false);
  const b = useQuery({
    queryKey: ['borrower', id, unmask],
    queryFn: () => api(`/borrowers/${id}${unmask ? '?unmask=true' : ''}`),
  });
  const apps = useQuery({
    queryKey: ['applications', 'borrower', id],
    queryFn: () => api(`/loan-applications?borrowerId=${id}`),
  });
  if (b.error) return <FormError error={b.error} />;
  const d = b.data?.data;
  if (!d) return <p>Loading…</p>;
  return (
    <section>
      <PageTitle
        actions={
          can('borrowers:write') && (
            <Link className="rounded border border-slate-400 px-4 py-2 text-sm" to={`/borrowers/${id}/edit`}>
              Edit
            </Link>
          )
        }
      >
        {d.fullName}
      </PageTitle>
      <BorrowerFacts d={d} />
      {can('pii:read') && !unmask && (
        <Button variant="secondary" className="mt-2" onClick={() => setUnmask(true)}>
          Show PAN and phone
        </Button>
      )}
      <h2 className="mb-2 mt-8 text-lg font-semibold">Applications</h2>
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
        ]}
        rows={apps.data?.data ?? []}
        rowKey={(a) => a.id}
      />
      <DocumentsPanel borrowerId={id} />
    </section>
  );
}

export function BorrowerEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const b = useQuery({ queryKey: ['borrower', id, false], queryFn: () => api(`/borrowers/${id}`) });
  const d = b.data?.data;
  const save = useSubmit(async (v) => {
    await api(`/borrowers/${id}`, { method: 'PATCH', ifMatch: d.version, body: borrowerBody(v) });
    navigate(`/borrowers/${id}`);
  });
  const remove = useSubmit(async () => {
    await api(`/borrowers/${id}`, { method: 'DELETE', ifMatch: d.version });
    navigate('/borrowers');
  });
  if (!d) return <FormError error={b.error} />;
  return (
    <section className="max-w-lg">
      <PageTitle>Edit borrower</PageTitle>
      <form onSubmit={save.onSubmit} className="flex flex-col gap-4">
        <FormError error={save.error ?? remove.error} />
        <Input label="Full name" name="fullName" defaultValue={d.fullName} required />
        <Input label="Date of birth" name="dateOfBirth" type="date" defaultValue={d.dateOfBirth} required />
        <Select
          label="Employment"
          name="employmentType"
          defaultValue={d.employmentType}
          options={EMPLOYMENT}
        />
        <Input
          label="Declared monthly income (₹)"
          name="income"
          defaultValue={d.declaredMonthlyIncome ? minorToRupees(d.declaredMonthlyIncome.amountMinor) : ''}
        />
        <Button type="submit" disabled={save.busy}>
          Save
        </Button>
      </form>
      <form onSubmit={remove.onSubmit} className="mt-8">
        <Button type="submit" variant="danger">
          Delete borrower
        </Button>
      </form>
    </section>
  );
}
