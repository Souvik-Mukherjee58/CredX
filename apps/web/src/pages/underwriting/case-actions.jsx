// The actions on an underwriting case the API allows the caller (allowedActions): claim, the maker's decision, and the
// checker's approval or return. Every call sends the case version as If-Match.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import {
  DecisionForm,
  decisionRequest,
  CheckerReturnForm,
  checkerReturnRequest,
} from '../../forms/underwriting.forms.js';
import { Button, Input, Select, TextArea, FormError } from '../../components/ui.jsx';

const DECISION_LABELS = {
  approve: ['APPROVE', 'Approve'],
  approve_with_conditions: ['APPROVE_WITH_CONDITIONS', 'Approve with conditions'],
  reject: ['REJECT', 'Reject'],
  refer_to_checker: ['REFER_TO_CHECKER', 'Refer to a checker'],
};

/** @param {{ kase: { id: string, version: number, allowedActions: string[] }, onDone: () => Promise<void> }} p */
function DecisionPanel({ kase, onDone }) {
  const options = kase.allowedActions
    .filter((a) => a in DECISION_LABELS)
    .map((a) => ({ value: DECISION_LABELS[a][0], label: DECISION_LABELS[a][1] }));
  const form = useZodForm(DecisionForm, {
    defaultValues: { decision: options[0]?.value, reasonCodes: '', conditions: '', justification: '' },
    onSubmit: async (v) => {
      await endpoints.underwriting.decide(kase.id, kase.version, decisionRequest(v));
      await onDone();
    },
  });
  if (options.length === 0) return null;
  return (
    <form onSubmit={form.submit} noValidate className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Decision</h2>
      <FormError error={form.error} />
      <Select label="Decision" options={options} {...form.field('decision')} />
      <Input
        label="Reason codes"
        hint="Comma-separated, such as INCOME_VERIFIED"
        {...form.field('reasonCodes')}
      />
      <TextArea label="Conditions (one per line)" {...form.field('conditions')} />
      <TextArea
        label="Justification"
        hint="Required when the decision goes against the recommendation"
        {...form.field('justification')}
      />
      <Button type="submit" disabled={form.busy}>
        Record decision
      </Button>
    </form>
  );
}

/** @param {{ kase: { id: string, version: number, allowedActions: string[] }, onDone: () => Promise<void> }} p */
function CheckerPanel({ kase, onDone }) {
  const approve = useAction(async () => {
    await endpoints.underwriting.checkerApprove(kase.id, kase.version);
    await onDone();
  });
  const ret = useZodForm(CheckerReturnForm, {
    defaultValues: { reason: '' },
    onSubmit: async (v) => {
      await endpoints.underwriting.checkerReturn(kase.id, kase.version, checkerReturnRequest(v));
      await onDone();
    },
  });
  const can = (/** @type {string} */ a) => kase.allowedActions.includes(a);
  if (!can('checker_approve') && !can('checker_return')) return null;
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Checker</h2>
      <FormError error={approve.error ?? ret.error} />
      {can('checker_approve') && (
        <Button disabled={approve.busy} onClick={() => approve.run()}>
          Approve as checker
        </Button>
      )}
      {can('checker_return') && (
        <form onSubmit={ret.submit} noValidate className="flex items-end gap-2">
          <Input label="Reason for return" {...ret.field('reason')} />
          <Button type="submit" variant="secondary" disabled={ret.busy}>
            Return to maker
          </Button>
        </form>
      )}
    </div>
  );
}

/** @param {{ kase: { id: string, version: number, allowedActions: string[] } }} p */
export function CaseActions({ kase }) {
  const qc = useQueryClient();
  const onDone = async () => {
    await qc.invalidateQueries({ queryKey: keys.case(kase.id) });
    await qc.invalidateQueries({ queryKey: ['cases'] });
  };
  const claim = useAction(async () => {
    await endpoints.underwriting.claim(kase.id, kase.version);
    await onDone();
  });
  return (
    <div className="mt-6 flex flex-col gap-4">
      {kase.allowedActions.includes('claim') && (
        <div>
          <FormError error={claim.error} />
          <Button disabled={claim.busy} onClick={() => claim.run()}>
            Claim case
          </Button>
        </div>
      )}
      <DecisionPanel key={`d-${kase.version}`} kase={kase} onDone={onDone} />
      <CheckerPanel key={`c-${kase.version}`} kase={kase} onDone={onDone} />
    </div>
  );
}
