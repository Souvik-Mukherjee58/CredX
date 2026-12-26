// Underwriting queue (FR-UW-01): cases oldest first, filtered by status, one page at a time by cursor.
import { useState } from 'react';
import { Link } from 'react-router';
import { useCases } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { Select, Table, Badge, FormError, PageTitle, Pager } from '../../components/ui.jsx';

const STATUSES = [
  { value: 'QUEUED', label: 'Queued' },
  { value: 'CLAIMED', label: 'Claimed' },
  { value: 'PENDING_APPROVAL', label: 'Waiting for a checker' },
  { value: 'DECIDED,CLOSED', label: 'Finished' },
];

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
      <div className="mb-4 max-w-xs">
        <Select
          label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            pages.reset();
          }}
          options={STATUSES}
        />
      </div>
      <FormError error={list.error} />
      <Table
        caption="Underwriting cases"
        columns={COLUMNS}
        rows={list.data?.data ?? []}
        rowKey={(c) => c.id}
      />
      <Pager pages={pages} nextCursor={list.data?.meta?.nextCursor} />
    </section>
  );
}
