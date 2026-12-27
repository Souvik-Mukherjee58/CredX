// A form that edits one versioned record. It saves against the version it was opened with, whatever the cache has
// loaded since, so someone else's change is always reported and never silently overwritten. Loading the latest data
// replaces only the fields the person has not touched, and shows the saved value beside those they have.
import { useState } from 'react';
import { useZodForm } from './useZodForm.js';

/**
 * @template {import('react-hook-form').FieldValues} I @template O @template {{ version: number }} R @template [S=void]
 * @param {import('zod').ZodType<O, I>} schema
 * @param {{ record: R, toValues: (record: R) => Record<string, string> & import('react-hook-form').DefaultValues<I>,
 *   load: () => Promise<R>, onSubmit: (values: O, record: R) => Promise<S>, onSaved: (saved: S) => void,
 *   apiFields?: Record<string, string> }} opts
 */
export function useRecordForm(schema, { record, toValues, load, onSubmit, onSaved, apiFields }) {
  const [base, setBase] = useState(record);
  /** @type {[Record<string, string>, (saved: Record<string, string>) => void]} */
  const [savedByOthers, setSavedByOthers] = useState({});
  const zod = useZodForm(schema, {
    defaultValues: toValues(record),
    apiFields,
    onSubmit: (values) => onSubmit(values, base),
    onSaved,
  });
  const { form, isField } = zod;
  /** @param {string} name */
  const isTouched = (name) => isField(name) && form.getFieldState(name, form.formState).isDirty;

  /** Goes on from the saved record; what was typed during the save stays. @param {R} saved */
  const rebase = (saved) => {
    setBase(saved);
    setSavedByOthers({});
    form.reset(toValues(saved), { keepDirtyValues: true });
  };

  const loadLatest = async () => {
    const latest = await load();
    const before = toValues(base);
    const values = toValues(latest);
    const clashes = Object.keys(values).filter((name) => isTouched(name) && values[name] !== before[name]);
    setSavedByOthers(Object.fromEntries(clashes.map((name) => [name, values[name]])));
    setBase(latest);
    form.reset(values, { keepDirtyValues: true });
    zod.clearError();
  };

  /** @param {import('./useZodForm.js').FieldName<I>} name */
  const field = (name) => ({
    ...zod.field(name),
    ...(name in savedByOthers
      ? { hint: `Saved by someone else meanwhile: ${savedByOthers[name] || '(empty)'}` }
      : {}),
  });

  return { ...zod, field, loadLatest, rebase };
}
