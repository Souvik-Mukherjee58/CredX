// Choosing one record of an API list of any length: the pages read so far, a button for more, and the chosen record
// always among the options, so what the screen shows is what will be sent.
import { useRef } from 'react';
import { LoadStatus } from './states.jsx';
import { Button } from './ui.jsx';
import { Select } from './fields.jsx';

/** @typedef {{ value: string, label: string }} Option */

/**
 * @param {{ label: string, name: string,
 *   result: import('./states.jsx').QueryResult<unknown> & { hasNextPage: boolean, fetchNextPage: () => unknown },
 *   options: Option[], value: string, onChange: (value: string) => unknown, error?: string,
 *   ref?: import('react').Ref<HTMLSelectElement> }} p
 *   `name` is what the records are called, in lower case and plural; `result` comes from a usePages hook
 */
export function RecordPicker({ label, name, result, options, value, onChange, error, ref }) {
  /** @type {import('react').RefObject<Option | undefined>} */
  const chosen = useRef(undefined);
  chosen.current =
    options.find((o) => o.value === value) ?? (chosen.current?.value === value ? chosen.current : undefined);
  const missing = chosen.current && !options.includes(chosen.current) ? [chosen.current] : [];
  return (
    <div className="flex flex-col gap-2">
      <Select
        ref={ref}
        label={label}
        error={error}
        value={chosen.current ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        options={[{ value: '', label: 'Choose…' }, ...missing, ...options]}
      />
      <LoadStatus result={result} name={name} empty={options.length === 0} />
      {result.hasNextPage && (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          disabled={result.isFetching}
          onClick={() => result.fetchNextPage()}
        >
          Show more {name}
        </Button>
      )}
    </div>
  );
}
