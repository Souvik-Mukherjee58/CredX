// The failure a panel shows. The actions of one panel share it, so a new attempt takes away what an earlier one said and
// the panel always shows how the last one ended.
import { useState } from 'react';

/** @typedef {{ error: unknown, show: (error: unknown) => void, clear: () => void }} Failure */

/** @returns {Failure} */
export function useFailure() {
  /** @type {[unknown, (error: unknown) => void]} */
  const [error, show] = useState();
  return { error, show, clear: () => show(null) };
}
