// Cursor paging for list pages (08 Pagination): the cursor of the page on screen, a stack of the cursors before it,
// and moves to the next page (the cursor the API returned), the previous page and the first page. Changing a filter
// calls reset(), so a cursor made for another filter is never sent.
import { useState } from 'react';

export function useCursorPages() {
  /** @type {[(string | undefined)[], (c: (string | undefined)[]) => void]} */
  const [stack, setStack] = useState([undefined]);
  const cursor = stack[stack.length - 1];
  return {
    cursor,
    isFirst: stack.length === 1,
    /** @param {string} nextCursor */
    next: (nextCursor) => setStack([...stack, nextCursor]),
    previous: () => setStack(stack.length > 1 ? stack.slice(0, -1) : stack),
    reset: () => setStack([undefined]),
  };
}
