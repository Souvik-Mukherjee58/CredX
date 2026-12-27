// Borrower detail: masked identifiers with an audited unmask, applications and documents (FR-BOR-02, NFR-SEC-04).
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useApplications, useBorrower } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { labelOf } from '../../lib/labels.js';
import { useCan } from '../../session.jsx';
import { Button, Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { CalendarDate } from '../../components/dates.jsx';
import { PagedTable } from '../../components/lists.jsx';
import { LoadStatus } from '../../components/states.jsx';
import { DocumentsPanel } from './documents.jsx';

/** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').LoanApplication>[]} */
const APPLICATION_COLUMNS = [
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
];

/** @param {{ d: import('../../api/endpoints.js').Borrower }} p */
function Facts({ d }) {
  return (
    <dl className="grid max-w-xl grid-cols-2 gap-2 rounded bg-white p-4">
      <dt className="font-medium">PAN</dt>
      <dd>{d.pan ?? d.panMasked}</dd>
      <dt className="font-medium">Phone</dt>
      <dd>{d.phone ?? d.phoneMasked ?? '-'}</dd>
      <dt className="font-medium">Date of birth</dt>
      <dd>
        <CalendarDate value={d.dateOfBirth} />
      </dd>
      <dt className="font-medium">Employment</dt>
      <dd>{labelOf('EmploymentType', d.employmentType)}</dd>
      <dt className="font-medium">Monthly income</dt>
      <dd>
        <MoneyText value={d.declaredMonthlyIncome} />
      </dd>
    </dl>
  );
}

/** The facts, with the identifiers masked until someone allowed to see them asks. @param {{ d: import('../../api/endpoints.js').Borrower }} p */
function BorrowerFacts({ d }) {
  const can = useCan();
  const [unmask, setUnmask] = useState(false);
  const unmasked = useBorrower(d.id, true, unmask);
  const shown = unmask ? unmasked.data?.data : undefined;
  return (
    <>
      <Facts d={{ ...d, pan: shown?.pan, phone: shown?.phone }} />
      {can('pii:read') && !unmask && (
        <Button variant="secondary" className="mt-2" onClick={() => setUnmask(true)}>
          Show PAN and phone
        </Button>
      )}
      {unmask && <LoadStatus result={unmasked} name="PAN and phone" />}
    </>
  );
}

export function BorrowerDetailPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const b = useBorrower(id, false);
  const pages = useCursorPages();
  const apps = useApplications({ borrowerId: id }, pages.cursor);
  const d = b.data?.data;
  if (!d) return <LoadStatus result={b} name="borrower" />;
  return (
    <section>
      <LoadStatus result={b} name="borrower" />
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
      <h2 className="mb-2 mt-8 text-lg font-semibold">Applications</h2>
      <PagedTable
        caption="Applications"
        columns={APPLICATION_COLUMNS}
        result={apps}
        pages={pages}
        rowKey={(a) => a.id}
      />
      <DocumentsPanel borrowerId={id} />
    </section>
  );
}
