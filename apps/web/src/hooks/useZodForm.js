// React Hook Form with a Zod schema (zodResolver). Field errors come from the schema first; API validation
// details whose path names a field are shown on that field, and the API message is shown above the form.
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { problemOf } from '../lib/problem.js';
import { useUnsaved } from '../lib/unsaved.js';

/** @template {import('react-hook-form').FieldValues} I @typedef {import('react-hook-form').Path<I>} FieldName the fields of a form whose inputs are `I` */

/**
 * @template {import('react-hook-form').FieldValues} I what the inputs hold
 * @template O what the schema makes of it
 * @param {import('zod').ZodType<O, I>} schema
 * @param {{ defaultValues: import('react-hook-form').DefaultValues<I>, onSubmit: (values: O) => Promise<void> | void,
 *   confirm?: (values: O) => string, keepsText?: boolean }} opts `confirm` gives the question to
 *   ask before an action that cannot be undone; `keepsText` false is for a search or calculator, where leaving loses nothing
 */
export function useZodForm(schema, { defaultValues, onSubmit, confirm, keepsText = true }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues });
  /** @type {[unknown, (error: unknown) => void]} */
  const [error, setError] = useState();
  const { isDirty, isSubmitting } = form.formState;
  const markSaved = useUnsaved(keepsText && isDirty && !isSubmitting);

  /** @param {string} path @returns {path is FieldName<I>} */
  const isField = (path) => Object.hasOwn(defaultValues, path);

  const submit = form.handleSubmit(async (values) => {
    if (confirm && !window.confirm(confirm(values))) return;
    setError(null);
    markSaved();
    try {
      await onSubmit(values);
      form.reset(form.getValues());
    } catch (err) {
      setError(err);
      for (const { path, message } of problemOf(err).details)
        if (isField(path)) form.setError(path, { message });
    }
  });

  /** @param {FieldName<I>} name */
  const errorOf = (name) => form.getFieldState(name, form.formState).error?.message;

  /** Props for Input and Select: name, ref, handlers and the field's error message. @param {FieldName<I>} name */
  const field = (name) => ({ ...form.register(name), error: errorOf(name) });

  /** Props for a RecordPicker, whose value the form holds. @param {FieldName<I>} name */
  const choice = (name) => {
    const { onChange } = form.register(name);
    return {
      value: String(form.watch(name) ?? ''),
      onChange: async (/** @type {string} */ value) => {
        await onChange({ target: { name, value } });
        await form.trigger(name);
      },
      error: errorOf(name),
    };
  };

  return {
    form,
    field,
    choice,
    isField,
    submit,
    error,
    clearError: () => setError(null),
    busy: isSubmitting,
  };
}
