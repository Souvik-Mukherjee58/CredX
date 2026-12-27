// React Hook Form with a Zod schema (zodResolver). Field errors come from the schema first; API validation
// details whose path names a field are shown on that field, and the API message is shown above the form.
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useUnsaved } from '../lib/unsaved.js';

/** @param {unknown} err @returns {{ path: string, message: string }[]} */
function detailsOf(err) {
  const details = err && typeof err === 'object' && 'details' in err ? err.details : null;
  return Array.isArray(details) ? details : [];
}

/**
 * @param {import('zod').ZodType} schema
 * @param {{ defaultValues?: Record<string, unknown>, onSubmit: (values: Record<string, unknown>) => Promise<void> | void,
 *   confirm?: (values: Record<string, unknown>) => string, keepsText?: boolean }} opts `confirm` gives the question to
 *   ask before an action that cannot be undone; `keepsText` false is for a search or calculator, where leaving loses nothing
 */
export function useZodForm(schema, { defaultValues, onSubmit, confirm, keepsText = true }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues });
  const [error, setError] = useState(null);
  const fields = new Set(Object.keys(defaultValues ?? {}));
  const { isDirty, isSubmitting } = form.formState;
  const markSaved = useUnsaved(keepsText && isDirty && !isSubmitting);

  const submit = form.handleSubmit(async (values) => {
    if (confirm && !window.confirm(confirm(values))) return;
    setError(null);
    markSaved();
    try {
      await onSubmit(values);
      form.reset(form.getValues());
    } catch (err) {
      setError(err);
      for (const d of detailsOf(err)) if (fields.has(d.path)) form.setError(d.path, { message: d.message });
    }
  });

  /** Props for Input and Select: name, ref, handlers and the field's error message. @param {string} name */
  const field = (name) => ({ ...form.register(name), error: form.formState.errors[name]?.message });

  /** Props for a RecordPicker, whose value the form holds. @param {string} name */
  const choice = (name) => ({
    value: String(form.watch(name) ?? ''),
    onChange: (/** @type {string} */ value) =>
      form.setValue(name, value, { shouldDirty: true, shouldValidate: true }),
    error: form.formState.errors[name]?.message,
  });

  return { form, field, choice, submit, error, clearError: () => setError(null), busy: isSubmitting };
}
