// Assessment of a submitted application (FR-ASM-01): bureau inputs and obligations, then the score and the queued
// underwriting case. With no approved model the recommendation is REFER and an underwriter decides.
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as endpoints from '../../api/endpoints.js';
import { keys } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { AssessmentForm, BUREAU_FIELDS, assessmentRequest } from '../../forms/underwriting.forms.js';
import { labelOf } from '../../lib/labels.js';
import { useCan } from '../../session.jsx';
import { Button } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';

/** @typedef {{ recommendation: import('@credx/contracts/responses').RecommendationValue, caseId: string } | undefined} Result */

/** @param {{ app: import('../../api/endpoints.js').LoanApplication, onAssessed: (result: Result) => void }} p */
function AssessForm({ app, onAssessed }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.application(app.id) });
  const form = useZodForm(AssessmentForm, {
    defaultValues: {
      monthlyObligations: '',
      historyMonths: '',
      delinquencies24m: '',
      utilization: '',
      inquiries6m: '',
    },
    apiFields: BUREAU_FIELDS,
    onSubmit: (v) => endpoints.applications.assess(app.id, app.version, assessmentRequest(v)),
    onSaved: ({ data }) => {
      onAssessed({ recommendation: data.score.recommendation, caseId: data.case.id });
      qc.setQueryData(keys.application(app.id), { data: data.application });
      void refresh(); // the assessment is done, however long this takes
    },
  });
  return (
    <form
      onSubmit={form.submit}
      noValidate
      className="mt-6 flex max-w-xl flex-col gap-3 rounded bg-white p-4"
    >
      <h2 className="text-lg font-semibold">Assessment</h2>
      <FormError error={form.error} onReload={() => refresh().then(form.clearError)} />
      <Input label="Monthly obligations (₹)" {...form.field('monthlyObligations')} />
      <Input label="Credit history (months)" inputMode="numeric" {...form.field('historyMonths')} />
      <Input label="Delinquencies in 24 months" inputMode="numeric" {...form.field('delinquencies24m')} />
      <Input label="Credit utilization (0 to 1.5)" inputMode="decimal" {...form.field('utilization')} />
      <Input label="Enquiries in 6 months" inputMode="numeric" {...form.field('inquiries6m')} />
      <Button type="submit" disabled={form.busy}>
        Run assessment
      </Button>
    </form>
  );
}

/** @param {{ app: import('../../api/endpoints.js').LoanApplication }} p */
export function AssessPanel({ app }) {
  const can = useCan();
  /** @type {[Result, (result: Result) => void]} */
  const [result, setResult] = useState();
  if (result)
    return (
      <p className="mt-4 rounded bg-white p-4" role="status">
        Assessment recorded. Recommendation: {labelOf('Recommendation', result.recommendation).toLowerCase()}.{' '}
        {can('underwriting:read') && (
          <Link className="text-blue-800 underline" to={`/underwriting/${result.caseId}`}>
            Open the case
          </Link>
        )}
      </p>
    );
  if (app.status !== 'SUBMITTED' || !can('assessments:run')) return null;
  return <AssessForm app={app} onAssessed={setResult} />;
}
