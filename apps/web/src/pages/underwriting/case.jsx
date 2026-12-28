// Underwriting case (FR-UW-02, FR-ASM-02): the case, the application, the score with its flags and reasons, every
// decision so far, and the actions the caller may take.
import { Link, useParams } from 'react-router';
import { useCase } from '../../hooks/queries.js';
import { labelOf, words } from '../../lib/labels.js';
import { Table, Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { DateTime } from '../../components/dates.jsx';
import { LoadStatus } from '../../components/states.jsx';
import { CaseActions } from './case-actions.jsx';

/** @typedef {import('@credx/contracts/responses').UnderwritingDecision} UnderwritingDecision */
/** @typedef {import('@credx/contracts/responses').CreditScore} CreditScore */

/** @type {import('../../components/ui.jsx').Column<UnderwritingDecision>[]} */
const DECISION_COLUMNS = [
  { key: 'createdAt', label: 'When', render: (d) => <DateTime value={d.createdAt} /> },
  { key: 'decidedByName', label: 'Decided by' },
  { key: 'kind', label: 'Decision', render: (d) => labelOf('DecisionKind', d.kind) },
  { key: 'reasonCodes', label: 'Reasons', render: (d) => d.reasonCodes.map(words).join(', ') },
  {
    key: 'conditions',
    label: 'Conditions',
    render: (d) => (d.conditions.length ? d.conditions.join('; ') : '-'),
  },
  { key: 'isOverride', label: 'Override', render: (d) => (d.isOverride ? `Yes: ${d.justification}` : 'No') },
];

/** @param {{ score: CreditScore | null }} p */
function ScorePanel({ score }) {
  return (
    <section aria-label="Score and reasons" className="mt-6 max-w-xl rounded bg-white p-4">
      <h2 className="mb-2 text-lg font-semibold">Score and reasons</h2>
      {!score && <p>Not assessed yet.</p>}
      {score && (
        <>
          <p>
            Recommendation: <Badge of="Recommendation" value={score.recommendation} />{' '}
            <span className="text-sm text-slate-700">
              {score.model ? `model ${score.model.version}` : 'no model served'}
            </span>
          </p>
          {score.flags.length > 0 && (
            <p className="mt-1 text-sm">
              Flags: {score.flags.map((x) => labelOf('ScoreFlag', x)).join(', ')}
            </p>
          )}
          <ul className="mt-2 list-disc pl-5 text-sm">
            {score.reasons.map((r) => (
              <li key={r.code}>{r.text}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function UnderwritingCasePage() {
  const { id = '' } = useParams();
  const detail = useCase(id);
  const d = detail.data?.data;
  if (!d) return <LoadStatus result={detail} name="case" />;
  const { case: kase, application: a } = d;
  return (
    <section>
      <LoadStatus result={detail} name="case" />
      <PageTitle>Case {kase.id.slice(0, 8)}</PageTitle>
      <dl className="grid max-w-xl grid-cols-2 gap-2 rounded bg-white p-4">
        <dt className="font-medium">Status</dt>
        <dd>
          <Badge of="CaseStatus" value={kase.status} />
        </dd>
        <dt className="font-medium">Assigned to</dt>
        <dd>{d.assigneeName ?? (kase.assigneeId ? 'Name not loaded yet' : '-')}</dd>
        <dt className="font-medium">Outcome</dt>
        <dd>
          {kase.outcome ? labelOf('CaseOutcome', kase.outcome) : '-'}
          {kase.conditionsMetAt && (
            <>
              {' '}
              (Conditions met <DateTime value={kase.conditionsMetAt} />)
            </>
          )}
        </dd>
        {kase.approvalLimit && (
          <>
            <dt className="font-medium">Maker approval limit</dt>
            <dd>
              <MoneyText value={kase.approvalLimit} />
            </dd>
          </>
        )}
        <dt className="font-medium">Application</dt>
        <dd>
          <Link className="text-blue-800 underline" to={`/applications/${a.id}`}>
            {a.referenceNo}
          </Link>
        </dd>
        <dt className="font-medium">Amount</dt>
        <dd>
          <MoneyText value={a.amount} />
        </dd>
        <dt className="font-medium">Tenure</dt>
        <dd>{a.tenureMonths} months</dd>
      </dl>
      <ScorePanel score={d.score} />
      <CaseActions kase={kase} />
      <h2 className="mb-2 mt-8 text-lg font-semibold">Decisions</h2>
      <Table caption="Decisions" columns={DECISION_COLUMNS} rows={d.decisions} rowKey={(x) => x.id} />
    </section>
  );
}
