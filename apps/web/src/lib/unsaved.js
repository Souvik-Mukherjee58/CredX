// What leaving the page would lose: text nobody has saved, or the answer to an action still running. One registry, because
// a router allows one blocker at a time.
import { useEffect, useId } from 'react';

export const LEAVE_QUESTION = 'You have unsaved changes. Leave this page and lose them?';
export const RUNNING_QUESTION = 'This is still being sent. Leave without waiting to see whether it worked?';

/** The question to ask for each. @type {Map<string, string>} */
const open = new Map();

/** The question to ask before the page is left; undefined when nothing would be lost. */
export const leaveQuestion = () => open.values().next().value;

/** Registers this component while `pending`. Returns a function that says it no longer is. @param {boolean} pending @param {string} [question] */
export function useUnsaved(pending, question = LEAVE_QUESTION) {
  const id = useId();
  useEffect(() => {
    if (pending) open.set(id, question);
    return () => {
      open.delete(id);
    };
  }, [id, pending, question]);
  return () => {
    open.delete(id);
  };
}
