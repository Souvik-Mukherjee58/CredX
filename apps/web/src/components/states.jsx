// The four states of anything read from the API: loading, failed (with Retry), empty and loaded. The status line stays
// in the page so a screen reader announces each change.
import { Link } from 'react-router';
import { Button } from './ui.jsx';
import { FormError } from './fields.jsx';

/** @template B @typedef {{ data?: B, error: Error | null, isFetching: boolean, refetch: () => unknown }} QueryResult a React Query result */

/** @param {{ result: QueryResult<unknown>, name: string, empty?: boolean }} p `name` is what is being loaded, in lower case */
export function LoadStatus({ result, name, empty = false }) {
  const loading = !result.data && result.isFetching;
  const text = loading ? `Loading ${name}…` : empty && !result.error ? 'Nothing here yet.' : '';
  return (
    <>
      <p role="status" className={text ? 'py-3 text-slate-700' : 'sr-only'}>
        {text}
      </p>
      {result.error && !loading && (
        <div className="mb-3 flex flex-col items-start gap-2">
          <FormError error={result.error} />
          {result.data !== undefined && <p>What is shown here may be out of date.</p>}
          <Button variant="secondary" disabled={result.isFetching} onClick={() => result.refetch()}>
            Retry
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * Shows `children(body)` once there is an API body, and keeps showing it while a later read runs or fails.
 * @template B
 * @param {{ result: QueryResult<B>, name: string, children: (body: B) => import('react').ReactNode }} p
 */
export function Loaded({ result, name, children }) {
  return (
    <>
      <LoadStatus result={result} name={name} />
      {result.data ? children(result.data) : null}
    </>
  );
}

/**
 * Said when more was typed while a save was on its way: what is saved, and that the rest is not.
 * @param {{ shown: boolean, record?: string, to?: string }} p `record` when the save created it, and its page if it has one
 */
export function PartlySaved({ shown, record, to }) {
  if (!shown) return null;
  return (
    <p role="status" className="rounded bg-green-50 p-3 text-sm">
      {record ? (
        <>
          The {record} is created, without what you typed after you sent it.{' '}
          {to && (
            <Link className="text-blue-800 underline" to={to}>
              Open the {record}
            </Link>
          )}
        </>
      ) : (
        'Saved, without what you typed after you sent it. Save again to add that.'
      )}
    </p>
  );
}
