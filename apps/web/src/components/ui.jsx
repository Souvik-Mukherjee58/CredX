// What every page is built from: Button, Table, Badge, MoneyText, PageTitle. Form controls are in fields.jsx, list paging
// in lists.jsx.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { formatMoney } from '../lib/money.js';
import { labelOf } from '../lib/labels.js';

/** @typedef {import('react').ReactNode} ReactNode */
/** @typedef {{ value: string, label: string }} Option */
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
    // On a narrow screen the table scrolls, not the page; it takes focus so the keyboard can scroll it.
    <div role="group" aria-label={caption} tabIndex={0} className="overflow-x-auto">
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
    </div>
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

/** A value of a contract list, in words. @param {{ of: import('../lib/labels.js').LabelList, value: string }} p */
export function Badge({ of, value }) {
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${BADGE[value] ?? 'bg-slate-200 text-slate-900'}`}
    >
      {labelOf(of, value)}
    </span>
  );
}

/** @param {{ value: import('@credx/contracts/responses').Money | null | undefined }} p */
export function MoneyText({ value }) {
  if (!value) return <span>-</span>;
  return <span className="tabular-nums">{formatMoney(value)}</span>;
}

/**
 * The heading of a page. It names the browser tab, and takes the focus after a navigation so that a screen reader reads
 * the new page and the keyboard starts there.
 * @param {{ children: ReactNode, actions?: ReactNode }} p
 */
export function PageTitle({ children, actions }) {
  /** @type {import('react').RefObject<HTMLHeadingElement | null>} */
  const heading = useRef(null);
  const navigated = useLocation().key !== 'default';
  useEffect(() => {
    document.title = `${heading.current?.textContent} · CredX`;
  });
  useEffect(() => {
    // Not from someone who has already moved on into the page.
    if (navigated && !document.activeElement?.closest('main')) heading.current?.focus();
  }, [navigated]);
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
      <h1 ref={heading} tabIndex={-1} className="min-w-0 text-2xl font-semibold break-words">
        {children}
      </h1>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}
