// The actions on an underwriting case the API allows the caller (allowedActions): claim, assign, the maker's decision,
// the checker's approval (with conditions or not) or return, and confirming conditions met. Every call sends the case
// version as If-Match.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useAssigneePages } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { usePanel } from '../../hooks/usePanel.js';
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

/** @typedef {(saved?: import('../../api/endpoints.js').One<UnderwritingCase>) => Promise<void>} OnDone shows the saved case, and reads everything about it again */

/** @type {Partial<Record<import('@credx/contracts/responses').CaseActionValue, import('zod').output<typeof import('@credx/contracts/schemas').MakerDecision>>>} the decision each allowed action offers */
const DECISION_OF = {
  approve: 'APPROVE',
  approve_with_conditions: 'APPROVE_WITH_CONDITIONS',
  reject: 'REJECT',
  refer_to_checker: 'REFER_TO_CHECKER',
};

/** @param {UnderwritingCase} kase */
const decisionsFor = (kase) => kase.allowedActions.flatMap((a) => DECISION_OF[a] ?? []);

/** @param {{ kase: UnderwritingCase, onDone: OnDone }} p */
function DecisionPanel({ kase, onDone }) {
  const options = decisionsFor(kase).map((value) => ({ value, label: labelOf('MakerDecision', value) }));
  const empty = { decision: options[0]?.value, reasonCodes: '', conditions: '', justification: '' };
  const form = useZodForm(DecisionForm, {
    defaultValues: empty,
    confirm: (v) =>
      `Record "${options.find((o) => o.value === v.decision)?.label}" for this case? It cannot be changed afterwards.`,
    onSubmit: (v) => endpoints.underwriting.decide(kase.id, kase.version, decisionRequest(v)),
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

/** @param {{ kase: UnderwritingCase, onDone: OnDone }} p */
function CheckerPanel({ kase, onDone }) {
  const panel = usePanel();
  const approve = useZodForm(CheckerApproveForm, {
    defaultValues: { conditions: '', justification: '' },
    confirm: () => 'Approve this case as checker? It cannot be changed afterwards.',
    panel,
    onSubmit: (v) => endpoints.underwriting.checkerApprove(kase.id, kase.version, checkerApproveRequest(v)),
    afterSave: () => ({ conditions: '', justification: '' }),
    onSaved: (saved) => {
      ret.form.reset();
      return onDone(saved);
    },
  });
  const ret = useZodForm(CheckerReturnForm, {
    defaultValues: { reason: '' },
    panel,
    onSubmit: (v) => endpoints.underwriting.checkerReturn(kase.id, kase.version, checkerReturnRequest(v)),
    afterSave: () => ({ reason: '' }),
    onSaved: (saved) => {
      approve.form.reset();
      return onDone(saved);
    },
  });
  const can = (/** @type {import('@credx/contracts/responses').CaseActionValue} */ a) =>
    kase.allowedActions.includes(a);
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded bg-white p-4">
      <h2 className="text-lg font-semibold">Checker</h2>
      <FormError
        error={panel.error}
        onReload={async () => {
          await onDone();
          panel.clear();
        }}
      />
      {can('checker_approve') && (
        <form onSubmit={approve.submit} noValidate className="flex flex-col gap-3">
          <TextArea
            label="Conditions for approval (one per line, optional)"
            {...approve.field('conditions')}
          />
          <TextArea
            label="Justification"
            hint="Required when the approval goes against the recommendation"
            {...approve.field('justification')}
          />
          <Button type="submit" disabled={panel.busy}>
            Approve as checker
          </Button>
        </form>
      )}
      {can('checker_return') && (
        <form onSubmit={ret.submit} noValidate className="flex flex-wrap items-end gap-2">
          <Input label="Reason for return" {...ret.field('reason')} />
          <Button type="submit" variant="secondary" disabled={panel.busy}>
            Return to maker
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * @param {{ kase: UnderwritingCase,
 *   onDone: OnDone }} p
 */
function AssignPanel({ kase, onDone }) {
  const members = useAssigneePages();
  // Another member only: the current assignee is not offered.
  const options = members.records
    .filter((m) => m.userId !== kase.assigneeId)
    .map((m) => ({ value: m.userId, label: m.fullName }));
  const [picked, setPicked] = useState('');
  const target = picked === kase.assigneeId ? '' : picked;
  const assign = useAction(async (/** @type {string | null} */ to) => {
    await onDone(await endpoints.underwriting.assign(kase.id, kase.version, to));
  });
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

/** @param {{ kase: UnderwritingCase, onDone: OnDone }} p */
function ConditionsPanel({ kase, onDone }) {
  const form = useZodForm(ConditionsMetForm, {
    defaultValues: { reason: '' },
    confirm: () => 'Confirm that every condition is met? This cannot be undone.',
    onSubmit: (v) => endpoints.underwriting.conditionsMet(kase.id, kase.version, conditionsMetRequest(v)),
    onSaved: onDone,
  });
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

/** @typedef {import('../../api/endpoints.js').One<import('@credx/contracts/responses').UnderwritingCaseDetail> | undefined} CachedCase */

/** Each panel is on the page only while the API allows it. @param {{ kase: UnderwritingCase }} p */
export function CaseActions({ kase }) {
  const qc = useQueryClient();
  /** @type {OnDone} */
  const onDone = async (saved) => {
    if (saved)
      qc.setQueryData(
        keys.case(kase.id),
        (/** @type {CachedCase} */ cached) =>
          cached && { ...cached, data: { ...cached.data, case: saved.data } },
      );
    await qc.invalidateQueries({ queryKey: keys.case(kase.id) });
    await qc.invalidateQueries({ queryKey: ['cases'] });
  };
  const can = (/** @type {import('@credx/contracts/responses').CaseActionValue} */ a) =>
    kase.allowedActions.includes(a);
  const claim = useAction(async () => {
    await onDone(await endpoints.underwriting.claim(kase.id, kase.version));
  });
  return (
    <div className="mt-6 flex flex-col gap-4">
      {can('claim') && (
        <div>
          <FormError error={claim.error} onReload={() => onDone().then(claim.clearError)} />
          <Button disabled={claim.busy} onClick={() => claim.run()}>
            Claim case
          </Button>
        </div>
      )}
      {can('assign') && <AssignPanel kase={kase} onDone={onDone} />}
      {decisionsFor(kase).length > 0 && <DecisionPanel kase={kase} onDone={onDone} />}
      {(can('checker_approve') || can('checker_return')) && <CheckerPanel kase={kase} onDone={onDone} />}
      {can('conditions_met') && <ConditionsPanel kase={kase} onDone={onDone} />}
    </div>
  );
}
