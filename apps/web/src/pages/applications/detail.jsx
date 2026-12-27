// Application detail with state history and the allowed actions (G1-5, G1-7; FR-APP-02, FR-APP-03).
import { Link, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useApplication, useHistory } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { usePanel } from '../../hooks/usePanel.js';
import { WithdrawForm, withdrawRequest } from '../../forms/application.forms.js';
import { labelOf } from '../../lib/labels.js';
import { useCan } from '../../session.jsx';
import { Button, Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';
import { DateTime } from '../../components/dates.jsx';
import { PagedTable } from '../../components/lists.jsx';
import { LoadStatus } from '../../components/states.jsx';
import { AssessPanel } from './assess.jsx';

/** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').HistoryEntry>[]} */
const HISTORY_COLUMNS = [
  { key: 'at', label: 'When', render: (h) => <DateTime value={h.at} /> },
  { key: 'action', label: 'Action', render: (h) => labelOf('ApplicationEvent', h.action) },
  {
    key: 'toStatus',
    label: 'New status',
    render: (h) => <Badge of="ApplicationStatus" value={h.toStatus} />,
  },
  { key: 'reason', label: 'Reason', render: (h) => h.reason ?? '-' },
];

/** @param {{ app: import('../../api/endpoints.js').LoanApplication }} p */
function ActionsPanel({ app }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.application(app.id) });
  /** Without waiting for the read after it: the action is done. @param {import('../../api/endpoints.js').One<import('../../api/endpoints.js').LoanApplication>} saved */
  const showSaved = (saved) => {
    qc.setQueryData(keys.application(app.id), saved);
    void refresh();
  };
  const panel = usePanel();
  const submitApp = useAction(
    async () => {
      showSaved(await endpoints.applications.act(app.id, { verb: 'submit', version: app.version, body: {} }));
    },
    {
      confirm: () => 'Submit this application? It cannot be edited afterwards.',
      panel,
    },
  );
  const withdraw = useZodForm(WithdrawForm, {
    defaultValues: { reason: '' },
    confirm: () => 'Withdraw this application? This cannot be undone.',
    panel,
    onSubmit: (v) =>
      endpoints.applications.act(app.id, {
        verb: 'withdraw',
        version: app.version,
        body: withdrawRequest(v),
      }),
    onSaved: showSaved,
  });
  return (
    <div className="mt-4 flex flex-col gap-3">
      <FormError
        error={panel.error}
        onReload={async () => {
          await refresh();
          panel.clear();
        }}
      />
      {app.allowedActions.includes('submit') && (
        <Button disabled={panel.busy} onClick={() => submitApp.run()}>
          Submit application
        </Button>
      )}
      {app.allowedActions.includes('withdraw') && (
        <form onSubmit={withdraw.submit} noValidate className="flex flex-wrap items-end gap-2">
          <Input label="Reason for withdrawal" {...withdraw.field('reason')} />
          <Button type="submit" variant="danger" disabled={panel.busy}>
            Withdraw
          </Button>
        </form>
      )}
    </div>
  );
}

/** @param {{ a: import('../../api/endpoints.js').LoanApplication }} p */
function Facts({ a }) {
  return (
    <dl className="grid max-w-xl grid-cols-2 gap-2 rounded bg-white p-4">
      <dt className="font-medium">Status</dt>
      <dd>
        <Badge of="ApplicationStatus" value={a.status} />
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
  );
}

export function ApplicationDetailPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const app = useApplication(id);
  const a = app.data?.data;
  const pages = useCursorPages();
  const history = useHistory(id, a?.version, pages.cursor);
  if (!a) return <LoadStatus result={app} name="application" />;
  const editable = a.status === 'DRAFT' && can('applications:write');
  return (
    <section>
      <LoadStatus result={app} name="application" />
      <PageTitle
        actions={
          editable && (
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
      <Facts a={a} />
      {can('applications:submit') && a.allowedActions.length > 0 && <ActionsPanel app={a} />}
      <AssessPanel app={a} />
      <h2 className="mb-2 mt-8 text-lg font-semibold">History</h2>
      <PagedTable
        caption="State history"
        columns={HISTORY_COLUMNS}
        result={history}
        pages={pages}
        rowKey={(h) => h.id}
      />
    </section>
  );
}
