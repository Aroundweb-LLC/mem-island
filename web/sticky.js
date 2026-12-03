// A page's head bar that stays in sight as the page scrolls (MI-69): a document's and a
// decision's. Its height, as --kb-page-head on its page, puts the editor's toolbar right under it.
import { useCallback, useRef } from 'react';

/** A ref for the head bar: it follows the bar's height while it is on the page. */
export function useStickyHead() {
  const watch = useRef(null);
  return useCallback((head) => {
    watch.current?.disconnect();
    watch.current = null;
    const page = head?.parentElement;
    if (!head || !page || typeof ResizeObserver === 'undefined') return;
    const measure = () => page.style.setProperty('--kb-page-head', `${head.offsetHeight}px`);
    measure();
    watch.current = new ResizeObserver(measure);
    watch.current.observe(head);
  }, []);
}
