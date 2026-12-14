// React Hook Form with a Zod schema (zodResolver). Field errors come from the schema first; API validation
// details whose path names a field are shown on that field, and the API message is shown above the form.
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

/** @param {unknown} err @returns {{ path: string, message: string }[]} */
function detailsOf(err) {
  const details = err && typeof err === 'object' && 'details' in err ? err.details : null;
  return Array.isArray(details) ? details : [];
}

/**
 * @param {import('zod').ZodType} schema
 * @param {{ defaultValues?: Record<string, unknown>, onSubmit: (values: Record<string, unknown>) => Promise<void> | void }} opts
 */
export function useZodForm(schema, { defaultValues, onSubmit }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues });
  const [error, setError] = useState(null);
  const fields = new Set(Object.keys(defaultValues ?? {}));

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setError(err);
      for (const d of detailsOf(err)) if (fields.has(d.path)) form.setError(d.path, { message: d.message });
    }
  });

  /** Props for Input and Select: name, ref, handlers and the field's error message. @param {string} name */
  const field = (name) => ({ ...form.register(name), error: form.formState.errors[name]?.message });

  return { form, field, submit, error, busy: form.formState.isSubmitting };
}
