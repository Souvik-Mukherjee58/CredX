// A form that edits one versioned record. It saves against the version it was opened with, whatever the cache has
// loaded since, so someone else's change is always reported and never silently overwritten. Loading the latest data
// replaces only the fields the person has not touched, and shows the saved value beside those they have.
import { useState } from 'react';
import { useZodForm } from './useZodForm.js';

/**
 * @template {{ version: number }} R
 * @param {import('zod').ZodType} schema
 * @param {{ record: R, toValues: (record: R) => Record<string, string>, load: () => Promise<R>,
 *   onSubmit: (values: Record<string, unknown>, record: R) => Promise<void> }} opts
 */
export function useRecordForm(schema, { record, toValues, load, onSubmit }) {
  const [base, setBase] = useState(record);
  const [savedByOthers, setSavedByOthers] = useState(/** @type {Record<string, string>} */ ({}));
  const zod = useZodForm(schema, {
    defaultValues: toValues(record),
    onSubmit: (values) => onSubmit(values, base),
  });
  const { dirtyFields } = zod.form.formState;

  /** Starts again from the saved record, as after a successful save. @param {R} saved */
  const rebase = (saved) => {
    setBase(saved);
    setSavedByOthers({});
    zod.form.reset(toValues(saved));
  };

  const loadLatest = async () => {
    const latest = await load();
    const before = toValues(base);
    const values = toValues(latest);
    const clashes = Object.keys(values).filter((name) => dirtyFields[name] && values[name] !== before[name]);
    setSavedByOthers(Object.fromEntries(clashes.map((name) => [name, values[name]])));
    setBase(latest);
    zod.form.reset(values, { keepDirtyValues: true });
    zod.clearError();
  };

  /** @param {string} name */
  const field = (name) => ({
    ...zod.field(name),
    ...(name in savedByOthers
      ? { hint: `Saved by someone else meanwhile: ${savedByOthers[name] || '(empty)'}` }
      : {}),
  });

  return { ...zod, field, loadLatest, rebase };
}
