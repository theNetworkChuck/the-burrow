/**
 * A title cut to its box at a word, never inside one ("Delayed
 * opening…", not "Delayed openin…"). The box is the nearest `[data-fit-box]`
 * around it: one line wide (a month bar) or a few lines tall (a month chip).
 * After layout, and again when the box changes size, the last whole words come
 * off until the box holds what is left and an ellipsis.
 */
import { useLayoutEffect, useRef, useState } from 'react';

export function FitWords({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.closest<HTMLElement>('[data-fit-box]');
    if (!el || !box) return;
    const fit = () => {
      // React set this span's text as its one text node; it is changed in place, so React's own updates still land.
      const node = el.firstChild;
      if (!node || node.nodeType !== 3) return;
      const over = () => box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
      node.nodeValue = text;
      const words = text.split(' ');
      while (words.length > 1 && over()) {
        words.pop();
        node.nodeValue = `${words.join(' ').replace(/[\s,;:·(–-]+$/, '')}…`;
      }
      setShown(node.nodeValue ?? text);
    };
    fit();
    let last = `${box.clientWidth}x${box.clientHeight}`;
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      const now = `${box.clientWidth}x${box.clientHeight}`;
      if (now !== last) { last = now; fit(); }
    }) : null;
    watch?.observe(box);
    void document.fonts?.ready.then(fit);
    return () => watch?.disconnect();
  }, [text]);
  return <span ref={ref}>{shown || text}</span>;
}
