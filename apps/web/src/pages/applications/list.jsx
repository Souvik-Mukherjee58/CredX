// Application list with a status filter (FR-APP-01).
import { useState } from 'react';
import { Link } from 'react-router';
import { useApplications } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { optionsOf } from '../../lib/labels.js';
import { useCan } from '../../session.jsx';
import { Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { FilterSelect, PagedTable } from '../../components/lists.jsx';

const STATUSES = [{ value: '', label: 'All statuses' }, ...optionsOf('ApplicationStatus')];

/** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').LoanApplication>[]} */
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
  { key: 'status', label: 'Status', render: (a) => <Badge of="ApplicationStatus" value={a.status} /> },
  { key: 'amount', label: 'Amount', render: (a) => <MoneyText value={a.amount} /> },
  { key: 'tenureMonths', label: 'Tenure (months)' },
];

export function ApplicationsPage() {
  const can = useCan();
  const [status, setStatus] = useState('');
  const pages = useCursorPages();
  const list = useApplications(status ? { status } : {}, pages.cursor);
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
      <FilterSelect label="Status" value={status} options={STATUSES} onChange={setStatus} pages={pages} />
      <PagedTable caption="Applications" columns={COLUMNS} result={list} pages={pages} rowKey={(a) => a.id} />
    </section>
  );
}
