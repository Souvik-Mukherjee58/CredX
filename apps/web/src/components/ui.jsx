// UI kit (blueprint section 11): Button, Input, TextArea, Select, Table, Pager, Badge, MoneyText, Modal, FormError,
// ErrorBoundary.
// Every control has a visible label and keyboard access (NFR-ACC-01).
import { Component, useEffect, useId, useRef } from 'react';
import { formatMoney } from '../lib/money.js';

const BTN = {
  primary: 'bg-blue-700 text-white hover:bg-blue-800 disabled:bg-slate-400',
  secondary: 'bg-white text-slate-900 border border-slate-400 hover:bg-slate-100',
  danger: 'bg-red-700 text-white hover:bg-red-800',
};

export function Button({ variant = 'primary', className = '', ...props }) {
  return (
    <button className={`rounded px-4 py-2 text-sm font-medium ${BTN[variant]} ${className}`} {...props} />
  );
}

function Field({ error, hint, children }) {
  return (
    <div className="flex flex-col gap-1">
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

export function Input({ label, error, hint, id, as: Tag = 'input', ...props }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field error={error} hint={hint}>
      <label htmlFor={fieldId} className="text-sm font-medium">
        {label}
      </label>
      <Tag
        id={fieldId}
        aria-invalid={error ? 'true' : undefined}
        className="rounded border border-slate-500 bg-white px-3 py-2"
        {...props}
      />
    </Field>
  );
}

/** A multi-line Input. */
export function TextArea(props) {
  return <Input as="textarea" rows={3} {...props} />;
}

/** Next, previous and first page for a cursor list. @param {{ pages: ReturnType<typeof import('../hooks/useCursorPages.js').useCursorPages>, nextCursor?: string | null }} p */
export function Pager({ pages, nextCursor }) {
  if (pages.isFirst && !nextCursor) return null;
  return (
    <nav aria-label="Pages" className="mt-3 flex gap-2">
      {!pages.isFirst && (
        <>
          <Button variant="secondary" onClick={pages.reset}>
            First page
          </Button>
          <Button variant="secondary" onClick={pages.previous}>
            Previous page
          </Button>
        </>
      )}
      {nextCursor && (
        <Button variant="secondary" onClick={() => pages.next(nextCursor)}>
          Next page
        </Button>
      )}
    </nav>
  );
}

export function Select({ label, options, error, id, ...props }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field error={error}>
      <label htmlFor={fieldId} className="text-sm font-medium">
        {label}
      </label>
      <select id={fieldId} className="rounded border border-slate-500 bg-white px-3 py-2" {...props}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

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
                {c.render ? c.render(r) : r[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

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

export function Badge({ value }) {
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-semibold ${BADGE[value] ?? 'bg-slate-200 text-slate-900'}`}
    >
      {value}
    </span>
  );
}

export function MoneyText({ value }) {
  if (!value) return <span>-</span>;
  return <span className="tabular-nums">{formatMoney(value)}</span>;
}

export function Modal({ title, open, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="rounded p-6 shadow-xl backdrop:bg-black/40"
    >
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

export function FormError({ error }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded border border-red-700 bg-red-50 p-3 text-sm text-red-900">
      <p>{error.message}</p>
      {error.details?.length > 0 && (
        <ul className="list-disc pl-5">
          {error.details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              {d.path}: {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="p-8">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p>Reload the page to try again.</p>
        </main>
      );
    }
    return this.props.children;
  }
}

export function PageTitle({ children, actions }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold">{children}</h1>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}
