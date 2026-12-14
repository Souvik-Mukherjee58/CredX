// Application list with a status filter (FR-APP-01).
import { useState } from 'react';
import { Link } from 'react-router';
import { useApplications } from '../../hooks/queries.js';
import { useCan } from '../../session.jsx';
import { Select, Table, Badge, MoneyText, FormError, PageTitle } from '../../components/ui.jsx';

const STATUSES = ['', 'DRAFT', 'SUBMITTED', 'WITHDRAWN'].map((s) => ({
  value: s,
  label: s || 'All statuses',
}));

const COLUMNS = [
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
];

export function ApplicationsPage() {
  const can = useCan();
  const [status, setStatus] = useState('');
  const list = useApplications(status ? { status } : {});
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
      <Table caption="Applications" columns={COLUMNS} rows={list.data?.data ?? []} rowKey={(a) => a.id} />
    </section>
  );
}
