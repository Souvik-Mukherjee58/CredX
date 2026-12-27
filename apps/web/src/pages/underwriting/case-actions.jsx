// The actions on an underwriting case the API allows the caller (allowedActions): claim, assign, the maker's decision,
// the checker's approval (with conditions or not) or return, and confirming conditions met. Every call sends the case
// version as If-Match.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useAssigneePages } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { useFailure } from '../../hooks/useFailure.js';
import { labelOf } from '../../lib/labels.js';
import { RecordPicker } from '../../components/picker.jsx';
import {
  DecisionForm,
  decisionRequest,
  CheckerReturnForm,
  checkerReturnRequest,
  CheckerApproveForm,
  checkerApproveRequest,
  ConditionsMetForm,
  conditionsMetRequest,
} from '../../forms/underwriting.forms.js';
import { Button } from '../../components/ui.jsx';
import { Input, Select, TextArea, FormError } from '../../components/fields.jsx';

/** @typedef {import('@credx/contracts/responses').UnderwritingCase} UnderwritingCase */

/** @type {Partial<Record<import('@credx/contracts/responses').CaseActionValue, import('zod').output<typeof import('@credx/contracts/schemas').MakerDecision>>>} the decision each allowed action offers */
const DECISION_OF = {
  approve: 'APPROVE',
  approve_with_conditions: 'APPROVE_WITH_CONDITIONS',
  reject: 'REJECT',
  refer_to_checker: 'REFER_TO_CHECKER',
};

/** @param {{ kase: UnderwritingCase, onDone: () => Promise<void> }} p */
function DecisionPanel({ kase, onDone }) {
  const options = kase.allowedActions
    .flatMap((a) => DECISION_OF[a] ?? [])
    .map((value) => ({ value, label: labelOf('MakerDecision', value) }));
  const empty = { decision: options[0]?.value, reasonCodes: '', conditions: '', justification: '' };
  const form = useZodForm(DecisionForm, {
    defaultValues: empty,
    confirm: (v) =>
      `Record "${options.find((o) => o.value === v.decision)?.label}" for this case? It cannot be changed afterwards.`,
    onSubmit: async (v) => {
      await endpoints.underwriting.decide(kase.id, kase.version, decisionRequest(v));
    },
    afterSave: () => empty,
    onSaved: onDone,
  });
  const { getValues, setValue } = form.form;
  const [first] = options;
  const stillOffered = options.some((o) => o.value === getValues('decision'));
  useEffect(() => {
    // Reloaded data may no longer allow the chosen decision; the typed reasons stay.
    if (first && !stillOffered) setValue('decision', first.value);
  }, [first, stillOffered, setValue]);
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

/** @param {{ kase: UnderwritingCase, onDone: () => Promise<void> }} p */
function CheckerPanel({ kase, onDone }) {
  const failure = useFailure();
  const approve = useZodForm(CheckerApproveForm, {
    defaultValues: { conditions: '' },
    confirm: () => 'Approve this case as checker? It cannot be changed afterwards.',
    failure,
    onSubmit: async (v) => {
      await endpoints.underwriting.checkerApprove(kase.id, kase.version, checkerApproveRequest(v));
    },
    afterSave: () => ({ conditions: '' }),
    onSaved: () => {
      ret.form.reset();
      return onDone();
    },
  });
  const ret = useZodForm(CheckerReturnForm, {
    defaultValues: { reason: '' },
    failure,
    onSubmit: async (v) => {
      await endpoints.underwriting.checkerReturn(kase.id, kase.version, checkerReturnRequest(v));
    },
    afterSave: () => ({ reason: '' }),
    onSaved: () => {
      approve.form.reset();
      return onDone();
    },
  });
  const can = (/** @type {import('@credx/contracts/responses').CaseActionValue} */ a) =>
    kase.allowedActions.includes(a);
  if (!can('checker_approve') && !can('checker_return')) return null;
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Checker</h2>
      <FormError
        error={failure.error}
        onReload={async () => {
          await onDone();
          failure.clear();
        }}
      />
      {can('checker_approve') && (
        <form onSubmit={approve.submit} noValidate className="flex flex-col gap-3">
          <TextArea
            label="Conditions for approval (one per line, optional)"
            {...approve.field('conditions')}
          />
          <Button type="submit" disabled={approve.busy}>
            Approve as checker
          </Button>
        </form>
      )}
      {can('checker_return') && (
        <form onSubmit={ret.submit} noValidate className="flex flex-wrap items-end gap-2">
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
 * @param {{ kase: UnderwritingCase,
 *   onDone: () => Promise<void> }} p
 */
function AssignPanel({ kase, onDone }) {
  const allowed = kase.allowedActions.includes('assign');
  const members = useAssigneePages(allowed);
  // Another member only: the current assignee is not offered.
  const options = members.records
    .filter((m) => m.userId !== kase.assigneeId)
    .map((m) => ({ value: m.userId, label: m.fullName }));
  const [picked, setPicked] = useState('');
  const target = picked === kase.assigneeId ? '' : picked;
  const assign = useAction(async (/** @type {string | null} */ to) => {
    await endpoints.underwriting.assign(kase.id, kase.version, to);
    await onDone();
  });
  if (!allowed) return null;
  return (
    <section aria-label="Assign" className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Assign</h2>
      <FormError error={assign.error} onReload={() => onDone().then(assign.clearError)} />
      <RecordPicker
        label="Assign to"
        name="members"
        result={members.result}
        options={options}
        value={target}
        onChange={setPicked}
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

/** @param {{ kase: UnderwritingCase, onDone: () => Promise<void> }} p */
function ConditionsPanel({ kase, onDone }) {
  const form = useZodForm(ConditionsMetForm, {
    defaultValues: { reason: '' },
    confirm: () => 'Confirm that every condition is met? This cannot be undone.',
    onSubmit: async (v) => {
      await endpoints.underwriting.conditionsMet(kase.id, kase.version, conditionsMetRequest(v));
    },
    onSaved: onDone,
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

/** @param {{ kase: UnderwritingCase }} p */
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
