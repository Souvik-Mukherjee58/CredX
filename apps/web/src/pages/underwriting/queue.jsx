// Underwriting queue (FR-UW-01): cases oldest first, everyone's or the reader's own, filtered by status, one page at a
// time by cursor.
import { useState } from 'react';
import { Link } from 'react-router';
import { useCases } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { waitingTime } from '../../lib/dates.js';
import { labelOf } from '../../lib/labels.js';
import { Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { DateTime } from '../../components/dates.jsx';
import { FilterSelect, PagedTable } from '../../components/lists.jsx';

const OPEN = 'QUEUED,CLAIMED,PENDING_APPROVAL';
const STATUSES = [
  { value: OPEN, label: 'Open' },
  ...OPEN.split(',').map((value) => ({ value, label: labelOf('CaseStatus', value) })),
  { value: 'DECIDED,CLOSED', label: 'Finished' },
];
const WHOSE = [
  { value: '', label: 'All cases' },
  { value: 'me', label: 'My cases' },
];

/** @type {import('../../components/ui.jsx').Column<import('@credx/contracts/responses').ListedCase>[]} */
const COLUMNS = [
  {
    key: 'id',
    label: 'Application',
    render: (c) => (
      <Link className="text-blue-800 underline" to={`/underwriting/${c.id}`}>
        {c.referenceNo}
      </Link>
    ),
  },
  { key: 'amount', label: 'Amount', render: (c) => <MoneyText value={c.applicationAmount} /> },
  { key: 'status', label: 'Status', render: (c) => <Badge of="CaseStatus" value={c.status} /> },
  { key: 'assignee', label: 'Assigned to', render: (c) => c.assigneeName ?? '-' },
  {
    key: 'waiting',
    label: 'Waiting',
    render: (c) => (OPEN.split(',').includes(c.status) ? waitingTime(c.createdAt) : '-'),
  },
  {
    key: 'recommendation',
    label: 'Recommendation',
    render: (c) => (c.recommendation ? labelOf('Recommendation', c.recommendation) : '-'),
  },
  { key: 'outcome', label: 'Outcome', render: (c) => (c.outcome ? labelOf('CaseOutcome', c.outcome) : '-') },
  { key: 'createdAt', label: 'Opened', render: (c) => <DateTime value={c.createdAt} /> },
];

export function UnderwritingQueuePage() {
  const [status, setStatus] = useState(OPEN);
  const [assignee, setAssignee] = useState('');
  const pages = useCursorPages();
  const list = useCases({ status, assignee: assignee || undefined, cursor: pages.cursor });
  return (
    <section>
      <PageTitle>Underwriting queue</PageTitle>
      <FilterSelect label="Cases" value={assignee} options={WHOSE} onChange={setAssignee} pages={pages} />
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
