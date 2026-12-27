// A button action with no form fields (delete, submit, download): busy and error state around one async call.
import { useEffect, useRef, useState } from 'react';
import { RUNNING_QUESTION, useUnsaved } from '../lib/unsaved.js';
import { usePanel } from './usePanel.js';

/**
 * @template {unknown[]} A
 * @param {(...args: A) => Promise<void>} fn
 * @param {{ confirm?: (...args: A) => string | null, onDone?: () => void, mayLeave?: boolean,
 *   panel?: import('./usePanel.js').Panel }} [opts] `confirm`: the question to ask before an action that cannot be
 *   undone; `onDone`: what follows a success while the button is still on the page; `mayLeave`: leaving meanwhile loses
 *   nothing worth a question; `panel`: shared with the other actions of the panel
 */
export function useAction(fn, { confirm, onDone, mayLeave = false, panel } = {}) {
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const own = usePanel();
  const { error, show, clear, busy, setBusy } = panel ?? own;
  const [running, setRunning] = useState(false);
  const settled = useUnsaved(running && !mayLeave, RUNNING_QUESTION);
  /** @param {A} args */
  const run = async (...args) => {
    const question = confirm?.(...args);
    if (question && !window.confirm(question)) return;
    clear();
    setBusy(true);
    setRunning(true);
    try {
      await fn(...args);
      settled();
      if (onPage.current) onDone?.();
    } catch (err) {
      show(err);
    } finally {
      setBusy(false);
      setRunning(false);
    }
  };
  return { run, error, busy, clearError: clear };
}
