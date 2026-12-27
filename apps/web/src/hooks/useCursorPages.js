// Cursor paging for list pages (08 Pagination): the cursor of the page on screen, a stack of the cursors before it,
// and moves to the next page (the cursor the API returned), the previous page and the first page. Changing a filter
// calls reset(), so a cursor made for another filter is never sent.
import { useState } from 'react';

/** The first page has no cursor. @type {(string | undefined)[]} */
const FIRST_PAGE = [undefined];

export function useCursorPages() {
  const [stack, setStack] = useState(FIRST_PAGE);
  const cursor = stack[stack.length - 1];
  return {
    cursor,
    isFirst: stack.length === 1,
    /** @param {string} nextCursor */
    next: (nextCursor) => setStack([...stack, nextCursor]),
    previous: () => setStack(stack.length > 1 ? stack.slice(0, -1) : stack),
    reset: () => setStack(FIRST_PAGE),
  };
}
