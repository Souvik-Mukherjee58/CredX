// Underwriting queue (FR-UW-01): cases oldest first, filtered by status, one page at a time by cursor.
import { useState } from 'react';
import { Link } from 'react-router';
import { useCases } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { Badge, PageTitle } from '../../components/ui.jsx';
import { FilterSelect, PagedTable } from '../../components/lists.jsx';

const STATUSES = [
  { value: 'QUEUED', label: 'Queued' },
  { value: 'CLAIMED', label: 'Claimed' },
  { value: 'PENDING_APPROVAL', label: 'Waiting for a checker' },
  { value: 'DECIDED,CLOSED', label: 'Finished' },
];

/** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').UnderwritingCase>[]} */
const COLUMNS = [
  {
    key: 'id',
    label: 'Case',
    render: (c) => (
      <Link className="text-blue-800 underline" to={`/underwriting/${c.id}`}>
        Case {c.id.slice(0, 8)}
      </Link>
    ),
  },
  { key: 'status', label: 'Status', render: (c) => <Badge value={c.status} /> },
  { key: 'recommendation', label: 'Recommendation', render: (c) => c.recommendation ?? '-' },
  { key: 'outcome', label: 'Outcome', render: (c) => c.outcome ?? '-' },
  { key: 'createdAt', label: 'Opened', render: (c) => new Date(c.createdAt).toLocaleString('en-IN') },
];

export function UnderwritingQueuePage() {
  const [status, setStatus] = useState('QUEUED');
  const pages = useCursorPages();
  const list = useCases({ status, cursor: pages.cursor });
  return (
    <section>
      <PageTitle>Underwriting queue</PageTitle>
      <FilterSelect label="Status" value={status} options={STATUSES} onChange={setStatus} pages={pages} />
      <PagedTable
        caption="Underwriting cases"
        columns={COLUMNS}
        result={list}
        pages={pages}
        rowKey={(c) => c.id}
      />
    </section>
  );
}
