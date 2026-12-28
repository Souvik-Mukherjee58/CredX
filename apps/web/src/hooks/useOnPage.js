// Whether a component is still on the page, for an answer that arrives later. A layout effect ends with the page; a
// plain one ends some time later, when the next page is already shown.
import { useLayoutEffect, useRef } from 'react';

export function useOnPage() {
  const onPage = useRef(true);
  useLayoutEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  return onPage;
}
