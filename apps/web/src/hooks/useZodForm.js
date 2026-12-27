// React Hook Form with a Zod schema (zodResolver). Field errors come from the schema first; API validation
// details whose path names a field are shown on that field, and the API message is shown above the form.
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { problemOf, withoutDetails } from '../lib/problem.js';
import { useUnsaved } from '../lib/unsaved.js';

/** @template {import('react-hook-form').FieldValues} I @typedef {import('react-hook-form').Path<I>} FieldName the fields of a form whose inputs are `I` */

/** One key for one thing to send: sending the same values again, after a failure, sends the same key. */
function useIdempotencyKey() {
  const last = useRef({ sent: '', key: '' });
  return {
    /** @param {unknown} values */
    keyFor: (values) => {
      const sent = JSON.stringify(values);
      if (last.current.sent !== sent) last.current = { sent, key: crypto.randomUUID() };
      return last.current.key;
    },
    forget: () => {
      last.current = { sent: '', key: '' };
    },
  };
}

/** Whether the component is still on the page. */
function useOnPage() {
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  return onPage;
}

/**
 * @template {import('react-hook-form').FieldValues} I what the inputs hold
 * @template O what the schema makes of it
 * @template [S=void] what the save returns
 * @param {import('zod').ZodType<O, I>} schema
 * @param {{ defaultValues: import('react-hook-form').DefaultValues<I>,
 *   onSubmit: (values: O, idempotencyKey: string) => Promise<S> | S, onSaved?: (saved: S) => Promise<void> | void,
 *   afterSave?: (sent: I) => I, confirm?: (values: O) => string, keepsText?: boolean,
 *   apiFields?: Record<string, string> }} opts `onSubmit` sends the values; `onSaved` follows a success while the form is
 *   still on the page; `afterSave` gives what the form holds next (what was sent, unless given); `confirm` gives the
 *   question to ask before an action that cannot be undone; `keepsText` false is for a search or calculator, where leaving
 *   loses nothing; `apiFields` maps an API field path to the form's field where the names differ
 */
export function useZodForm(
  schema,
  { defaultValues, onSubmit, onSaved, afterSave = (sent) => sent, confirm, keepsText = true, apiFields = {} },
) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues });
  /** @type {[unknown, (error: unknown) => void]} */
  const [error, setError] = useState();
  const { isDirty, isSubmitting } = form.formState;
  const markSaved = useUnsaved(keepsText && isDirty);
  const idempotency = useIdempotencyKey();
  const onPage = useOnPage();

  /** @param {string} path @returns {path is FieldName<I>} */
  const isField = (path) => Object.hasOwn(defaultValues, path);

  /** The form field an API path is about: "conditions.3" is `conditions`. @param {string} path */
  const fieldOf = (path) => {
    const parts = path.split('.');
    const paths = parts.map((_, i) => parts.slice(0, parts.length - i).join('.'));
    return paths.map((p) => apiFields[p] ?? p).find(isField);
  };

  /** Shows an API failure: each detail at its field, the rest above the form. @param {unknown} err */
  const showFailure = (err) => {
    const placed = problemOf(err).details.flatMap((detail) => {
      const name = fieldOf(detail.path);
      return name ? [{ detail, name }] : [];
    });
    placed.forEach(({ detail, name }, i) =>
      form.setError(name, { message: detail.message }, { shouldFocus: i === 0 }),
    );
    setError(
      withoutDetails(
        err,
        placed.map((p) => p.detail),
      ),
    );
  };

  /** `sent` is saved. What was typed while it was on its way is not, and stays. @param {I} sent */
  const settle = (sent) => {
    const now = form.getValues();
    const later = Object.keys(now)
      .filter(isField)
      .filter((name) => now[name] !== sent[name]);
    form.reset(afterSave(sent));
    for (const name of later) form.setValue(name, now[name], { shouldDirty: true });
    if (later.length === 0) markSaved();
  };

  const submit = form.handleSubmit(async (values) => {
    if (confirm && !window.confirm(confirm(values))) return;
    setError(null);
    const sent = form.getValues();
    try {
      const saved = await onSubmit(values, idempotency.keyFor(values));
      idempotency.forget();
      if (!onPage.current) return;
      settle(sent);
      await onSaved?.(saved);
    } catch (err) {
      showFailure(err);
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
    markSaved,
    busy: isSubmitting,
  };
}
