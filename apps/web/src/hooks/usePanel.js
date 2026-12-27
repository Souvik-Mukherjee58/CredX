// What the actions of one panel share: the failure of the last attempt, so a new attempt takes away what an earlier one
// said, and whether one is running, so a second cannot start on a record the first is changing.
import { useState } from 'react';

/** @typedef {{ error: unknown, show: (error: unknown) => void, clear: () => void, busy: boolean, setBusy: (busy: boolean) => void }} Panel */

/** @returns {Panel} */
export function usePanel() {
  /** @type {[unknown, (error: unknown) => void]} */
  const [error, show] = useState();
  const [busy, setBusy] = useState(false);
  return { error, show, clear: () => show(null), busy, setBusy };
}
