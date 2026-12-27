// The forms on screen that hold text nobody has saved. One registry, because a router allows one blocker at a time.
import { useEffect, useId } from 'react';

/** @type {Set<string>} */
const forms = new Set();

export const LEAVE_QUESTION = 'You have unsaved changes. Leave this page and lose them?';
export const hasUnsaved = () => forms.size > 0;

/** Marks this component's form as unsaved while `dirty`. Returns a function that says the text is now saved. @param {boolean} dirty */
export function useUnsaved(dirty) {
  const id = useId();
  useEffect(() => {
    if (dirty) forms.add(id);
    return () => {
      forms.delete(id);
    };
  }, [id, dirty]);
  return () => forms.delete(id);
}
