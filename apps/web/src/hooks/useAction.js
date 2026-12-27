// A button action with no form fields (delete, submit, download): busy and error state around one async call.
import { useEffect, useRef, useState } from 'react';
import { useFailure } from './useFailure.js';

/**
 * @template {unknown[]} A
 * @param {(...args: A) => Promise<void>} fn
 * @param {{ confirm?: (...args: A) => string | null, onDone?: () => void,
 *   failure?: import('./useFailure.js').Failure }} [opts] `confirm`: the question to ask before an action that cannot be
 *   undone; `onDone`: what follows a success while the button is still on the page; `failure`: shared with the other
 *   actions of the panel
 */
export function useAction(fn, { confirm, onDone, failure } = {}) {
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const own = useFailure();
  const { error, show, clear } = failure ?? own;
  const [busy, setBusy] = useState(false);
  /** @param {A} args */
  const run = async (...args) => {
    const question = confirm?.(...args);
    if (question && !window.confirm(question)) return;
    clear();
    setBusy(true);
    try {
      await fn(...args);
      if (onPage.current) onDone?.();
    } catch (err) {
      show(err);
    } finally {
      setBusy(false);
    }
  };
  return { run, error, busy, clearError: clear };
}
