// Form controls: each has a visible label, and its hint and error are read out with it (NFR-ACC-01).
import { useId } from 'react';
import { fieldLabel, problemOf } from '../lib/problem.js';
import { Button } from './ui.jsx';

/** @typedef {import('react').ReactNode} ReactNode */
/** @typedef {import('react-hook-form').UseFormRegisterReturn & { error?: string, hint?: string }} FieldProps what a form hook gives a control */
/** @typedef {{ label: string, error?: string, hint?: string }} Labelled what every form control takes */

const CONTROL = 'w-full rounded border border-slate-500 bg-white px-3 py-2';

/** The attributes that tie a control to its label, hint and error. @param {Labelled & { id?: string }} p */
function useControl({ id, error, hint }) {
  const auto = useId();
  const fieldId = id ?? auto;
  const describedBy = [hint && `${fieldId}-hint`, error && `${fieldId}-error`].filter(Boolean).join(' ');
  /** @type {true | undefined} */
  const invalid = error ? true : undefined;
  return { id: fieldId, 'aria-describedby': describedBy || undefined, 'aria-invalid': invalid };
}

/** A label, its control, and the hint and error below it. @param {Labelled & { id: string, children: ReactNode }} p */
function Field({ id, label, error, hint, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** @param {import('react').ComponentProps<'input'> & Labelled} p */
export function Input({ label, error, hint, id, ...props }) {
  const control = useControl({ id, label, error, hint });
  return (
    <Field id={control.id} label={label} error={error} hint={hint}>
      <input className={CONTROL} {...control} {...props} />
    </Field>
  );
}

/** A multi-line Input. @param {import('react').ComponentProps<'textarea'> & Labelled} p */
export function TextArea({ label, error, hint, id, ...props }) {
  const control = useControl({ id, label, error, hint });
  return (
    <Field id={control.id} label={label} error={error} hint={hint}>
      <textarea rows={3} className={CONTROL} {...control} {...props} />
    </Field>
  );
}

/** @param {import('react').ComponentProps<'select'> & Labelled & { options: import('./ui.jsx').Option[] }} p */
export function Select({ label, options, error, hint, id, ...props }) {
  const control = useControl({ id, label, error, hint });
  return (
    <Field id={control.id} label={label} error={error} hint={hint}>
      <select className={CONTROL} {...control} {...props}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** The message for working on old data, which the latest data puts right. @type {Record<string, string>} */
const OUTDATED = {
  VERSION_MISMATCH:
    'Someone else changed this after you opened it, so nothing was saved. What you typed is still here.',
  CHANGED_MEANWHILE:
    'This has changed since you opened it, perhaps by your own last save, whose answer did not arrive. Load the latest data to see what is saved. What you typed is still here.',
  INVALID_STATE_TRANSITION: 'This is no longer possible: the status has changed since you opened the page.',
};

/** @param {string} code a conflict says itself what is in the way */
const isOutdated = (code) => code in OUTDATED || code === 'CONFLICT';

/** @param {{ error: unknown, onReload?: () => unknown }} p `onReload` is offered when the person was working on old data */
export function FormError({ error, onReload }) {
  if (!error) return null;
  const reload = async () => {
    try {
      await onReload?.();
    } catch {
      // The page shows a failed read itself; this message stays.
    }
  };
  const { code, message, details } = problemOf(error);
  return (
    <div role="alert" className="rounded border border-red-700 bg-red-50 p-3 text-sm text-red-900">
      <p>{OUTDATED[code] ?? message}</p>
      {details.length > 0 && (
        <ul className="list-disc pl-5">
          {details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              {fieldLabel(d.path)}: {d.message}
            </li>
          ))}
        </ul>
      )}
      {onReload && isOutdated(code) && (
        <Button type="button" variant="secondary" className="mt-2" onClick={reload}>
          Load the latest data
        </Button>
      )}
    </div>
  );
}
