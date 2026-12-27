// The actions on an underwriting case the API allows the caller (allowedActions): claim, assign, the maker's decision,
// the checker's approval (with conditions or not) or return, and confirming conditions met. Every call sends the case
// version as If-Match.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { useUnsaved } from '../../lib/unsaved.js';
import { LoadStatus } from '../../components/states.jsx';
import {
  DecisionForm,
  decisionRequest,
  CheckerReturnForm,
  checkerReturnRequest,
  checkerApproveRequest,
  ConditionsMetForm,
  conditionsMetRequest,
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
    confirm: (v) =>
      `Record "${options.find((o) => o.value === v.decision)?.label}" for this case? It cannot be changed afterwards.`,
    onSubmit: async (v) => {
      await endpoints.underwriting.decide(kase.id, kase.version, decisionRequest(v));
      form.form.reset();
      await onDone();
    },
  });
  const { getValues, setValue } = form.form;
  const offered = options.map((o) => o.value).join();
  useEffect(() => {
    // Reloaded data may no longer allow the chosen decision; the typed reasons stay.
    const [first] = offered.split(',');
    if (first && !offered.split(',').includes(getValues('decision'))) setValue('decision', first);
  }, [offered, getValues, setValue]);
  if (options.length === 0) return null;
  return (
    <form onSubmit={form.submit} noValidate className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Decision</h2>
      <FormError error={form.error} onReload={() => onDone().then(form.clearError)} />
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
  const [conditions, setConditions] = useState('');
  useUnsaved(conditions !== '');
  const approve = useAction(
    async () => {
      await endpoints.underwriting.checkerApprove(kase.id, kase.version, checkerApproveRequest(conditions));
      setConditions('');
      await onDone();
    },
    { confirm: () => 'Approve this case as checker? It cannot be changed afterwards.' },
  );
  const ret = useZodForm(CheckerReturnForm, {
    defaultValues: { reason: '' },
    onSubmit: async (v) => {
      await endpoints.underwriting.checkerReturn(kase.id, kase.version, checkerReturnRequest(v));
      ret.form.reset();
      await onDone();
    },
  });
  const can = (/** @type {string} */ a) => kase.allowedActions.includes(a);
  if (!can('checker_approve') && !can('checker_return')) return null;
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Checker</h2>
      <FormError
        error={approve.error ?? ret.error}
        onReload={async () => {
          await onDone();
          approve.clearError();
          ret.clearError();
        }}
      />
      {can('checker_approve') && (
        <>
          <TextArea
            label="Conditions for approval (one per line, optional)"
            value={conditions}
            onChange={(e) => setConditions(e.target.value)}
          />
          <Button disabled={approve.busy} onClick={() => approve.run()}>
            Approve as checker
          </Button>
        </>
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

/**
 * @param {{ kase: { id: string, version: number, allowedActions: string[], assigneeId?: string | null },
 *   onDone: () => Promise<void> }} p
 */
function AssignPanel({ kase, onDone }) {
  const allowed = kase.allowedActions.includes('assign');
  const members = useQuery({
    queryKey: ['assignees'],
    queryFn: () => endpoints.underwriting.assignees(),
    enabled: allowed,
  });
  // Another member only: the current assignee is not offered (review round 2, finding 7).
  const options = (members.data?.data ?? [])
    .filter((/** @type {{ userId: string }} */ m) => m.userId !== kase.assigneeId)
    .map((/** @type {{ userId: string, fullName: string }} */ m) => ({ value: m.userId, label: m.fullName }));
  const [picked, setPicked] = useState('');
  const assign = useAction(async (/** @type {string | null} */ to) => {
    await endpoints.underwriting.assign(kase.id, kase.version, to);
    await onDone();
  });
  if (!allowed) return null;
  const target = options.some((o) => o.value === picked) ? picked : (options[0]?.value ?? '');
  return (
    <section aria-label="Assign" className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Assign</h2>
      <FormError error={assign.error} onReload={() => onDone().then(assign.clearError)} />
      <LoadStatus result={members} name="members" empty={members.data && options.length === 0} />
      <Select
        label="Assign to"
        options={options}
        value={target}
        onChange={(e) => setPicked(e.target.value)}
      />
      <div className="flex gap-2">
        <Button disabled={assign.busy || !target} onClick={() => assign.run(target)}>
          Assign case
        </Button>
        <Button variant="secondary" disabled={assign.busy} onClick={() => assign.run(null)}>
          Return to queue
        </Button>
      </div>
    </section>
  );
}

/** @param {{ kase: { id: string, version: number, allowedActions: string[] }, onDone: () => Promise<void> }} p */
function ConditionsPanel({ kase, onDone }) {
  const form = useZodForm(ConditionsMetForm, {
    defaultValues: { reason: '' },
    confirm: () => 'Confirm that every condition is met? This cannot be undone.',
    onSubmit: async (v) => {
      await endpoints.underwriting.conditionsMet(kase.id, kase.version, conditionsMetRequest(v));
      await onDone();
    },
  });
  if (!kase.allowedActions.includes('conditions_met')) return null;
  return (
    <section aria-label="Conditions" className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Conditions</h2>
      <FormError error={form.error} onReload={() => onDone().then(form.clearError)} />
      <form onSubmit={form.submit} noValidate className="flex flex-col gap-2">
        <TextArea label="How the conditions were met" {...form.field('reason')} />
        <Button type="submit" disabled={form.busy}>
          Confirm conditions met
        </Button>
      </form>
    </section>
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
          <FormError error={claim.error} onReload={() => onDone().then(claim.clearError)} />
          <Button disabled={claim.busy} onClick={() => claim.run()}>
            Claim case
          </Button>
        </div>
      )}
      <AssignPanel kase={kase} onDone={onDone} />
      <DecisionPanel kase={kase} onDone={onDone} />
      <CheckerPanel kase={kase} onDone={onDone} />
      <ConditionsPanel kase={kase} onDone={onDone} />
    </div>
  );
}
