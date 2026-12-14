// A button action with no form fields (delete, submit, download): busy and error state around one async call.
import { useState } from 'react';

/** @template {unknown[]} A @param {(...args: A) => Promise<void>} fn */
export function useAction(fn) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  /** @param {A} args */
  const run = async (...args) => {
    setError(null);
    setBusy(true);
    try {
      await fn(...args);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return { run, error, busy };
}
