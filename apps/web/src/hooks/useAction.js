// A button action with no form fields (delete, submit, download): busy and error state around one async call.
import { useState } from 'react';

/**
 * @template {unknown[]} A
 * @param {(...args: A) => Promise<void>} fn
 * @param {{ confirm?: (...args: A) => string | null }} [opts] the question to ask before an action that cannot be undone
 */
export function useAction(fn, { confirm } = {}) {
  /** @type {[unknown, (error: unknown) => void]} */
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  /** @param {A} args */
  const run = async (...args) => {
    const question = confirm?.(...args);
    if (question && !window.confirm(question)) return;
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
  return { run, error, busy, clearError: () => setError(null) };
}
