// UI kit (blueprint section 11): Button, Input, TextArea, Select, Table, Badge, MoneyText, FormError, ErrorBoundary.
// List paging components are in lists.jsx.
// Every control has a visible label and keyboard access (NFR-ACC-01).
import { Component, useId } from 'react';
import { formatMoney } from '../lib/money.js';
import { problemOf } from '../lib/problem.js';

/** @typedef {import('react').ReactNode} ReactNode */
/** @typedef {{ value: string, label: string }} Option */
/** @typedef {import('react-hook-form').UseFormRegisterReturn & { error?: string, hint?: string }} FieldProps what a form hook gives a control */
/** @typedef {{ label: string, error?: string, hint?: string }} Labelled what every form control takes */
/**
 * One table column: `render` makes the cell, or `key` names a text or number of the row.
 * @template T
 * @typedef {{ key: string, label: string, render: (row: T) => ReactNode }
 *   | { key: keyof T & string, label: string, render?: undefined }} Column
 */

const BTN = {
  primary: 'bg-blue-700 text-white hover:bg-blue-800 disabled:bg-slate-400',
  secondary: 'bg-white text-slate-900 border border-slate-400 hover:bg-slate-100',
  danger: 'bg-red-700 text-white hover:bg-red-800',
};

/** A plain button unless told otherwise: one inside a form must not submit it by accident. @param {import('react').ComponentProps<'button'> & { variant?: keyof typeof BTN }} p */
export function Button({ variant = 'primary', type = 'button', className = '', ...props }) {
  return (
    <button
      type={type}
      className={`rounded px-4 py-2 text-sm font-medium ${BTN[variant]} ${className}`}
      {...props}
    />
  );
}

const CONTROL = 'rounded border border-slate-500 bg-white px-3 py-2';

/** A label, its control, and the hint and error below it. @param {Labelled & { id: string, children: ReactNode }} p */
function Field({ id, label, error, hint, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-slate-600">{hint}</p>}
      {error && (
        <p className="text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** @param {import('react').ComponentProps<'input'> & Labelled} p */
export function Input({ label, error, hint, id, ...props }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field id={fieldId} label={label} error={error} hint={hint}>
      <input id={fieldId} aria-invalid={error ? 'true' : undefined} className={CONTROL} {...props} />
    </Field>
  );
}

/** A multi-line Input. @param {import('react').ComponentProps<'textarea'> & Labelled} p */
export function TextArea({ label, error, hint, id, ...props }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field id={fieldId} label={label} error={error} hint={hint}>
      <textarea
        id={fieldId}
        rows={3}
        aria-invalid={error ? 'true' : undefined}
        className={CONTROL}
        {...props}
      />
    </Field>
  );
}

/** @param {import('react').ComponentProps<'select'> & Labelled & { options: Option[] }} p */
export function Select({ label, options, error, hint, id, ...props }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field id={fieldId} label={label} error={error} hint={hint}>
      <select id={fieldId} className={CONTROL} {...props}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A column without `render` shows the row's text or number. @template T @param {T} row @param {Column<T>} column */
function cellOf(row, column) {
  if (column.render) return column.render(row);
  const value = row[column.key];
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

/**
 * @template T
 * @param {{ caption: string, columns: Column<T>[], rows: T[], rowKey: (row: T) => string | number, empty?: string }} p
 */
export function Table({ caption, columns, rows, rowKey, empty = 'Nothing here yet.' }) {
  return (
    <table className="w-full border-collapse bg-white text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" className="border-b border-slate-300 px-3 py-2 font-semibold">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={columns.length} className="px-3 py-4 text-slate-600">
              {empty}
            </td>
          </tr>
        )}
        {rows.map((r) => (
          <tr key={rowKey(r)} className="border-b border-slate-200">
            {columns.map((c) => (
              <td key={c.key} className="px-3 py-2">
                {cellOf(r, c)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** @type {Record<string, string>} */
const BADGE = {
  DRAFT: 'bg-slate-200 text-slate-900',
  QUEUED: 'bg-blue-100 text-blue-900',
  CLAIMED: 'bg-indigo-100 text-indigo-900',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-900',
  APPROVED: 'bg-green-100 text-green-900',
  REJECTED: 'bg-red-100 text-red-900',
  SUBMITTED: 'bg-blue-100 text-blue-900',
  WITHDRAWN: 'bg-amber-100 text-amber-900',
  ACTIVE: 'bg-green-100 text-green-900',
};

/** @param {{ value: string }} p */
export function Badge({ value }) {
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-semibold ${BADGE[value] ?? 'bg-slate-200 text-slate-900'}`}
    >
      {value}
    </span>
  );
}

/** @param {{ value: import('@credx/contracts/responses').Money | null | undefined }} p */
export function MoneyText({ value }) {
  if (!value) return <span>-</span>;
  return <span className="tabular-nums">{formatMoney(value)}</span>;
}

/** The message for working on old data; null keeps the API's own. @type {Record<string, string | null>} */
const CONFLICT = {
  VERSION_MISMATCH:
    'Someone else changed this after you opened it, so nothing was saved. What you typed is still here.',
  INVALID_STATE_TRANSITION: null,
};

/** @param {{ error: unknown, onReload?: () => unknown }} p `onReload` is offered when the person was working on old data */
export function FormError({ error, onReload }) {
  if (!error) return null;
  const { code, message, details } = problemOf(error);
  return (
    <div role="alert" className="rounded border border-red-700 bg-red-50 p-3 text-sm text-red-900">
      <p>{CONFLICT[code] ?? message}</p>
      {details.length > 0 && (
        <ul className="list-disc pl-5">
          {details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              {d.path}: {d.message}
            </li>
          ))}
        </ul>
      )}
      {onReload && code in CONFLICT && (
        <Button type="button" variant="secondary" className="mt-2" onClick={onReload}>
          Load the latest data
        </Button>
      )}
    </div>
  );
}

/** @typedef {{ children?: ReactNode, resetKey?: string }} BoundaryProps */

/** Catches a page that breaks. A new `resetKey` (the next navigation) tries again. @extends {Component<BoundaryProps, { failed: boolean }>} */
export class ErrorBoundary extends Component {
  /** @param {BoundaryProps} props */
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  /** @param {BoundaryProps} previous */
  componentDidUpdate(previous) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) {
      return (
        <section role="alert" className="p-8">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p>Reload the page to try again.</p>
        </section>
      );
    }
    return this.props.children;
  }
}

/** @param {{ children: ReactNode, actions?: ReactNode }} p */
export function PageTitle({ children, actions }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold">{children}</h1>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}
