import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** Rows drawn above and below the visible part, so quick scrolling shows no gaps. */
const SPARE = 10;

/** Works out which rows of a long list are on screen. Every row is as high as the probe element. */
export function useRowWindow(count: number) {
  const scroller = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ first: 0, last: 60, height: 28 });

  const measure = useCallback((): void => {
    const box = scroller.current!;
    const height = probe.current!.offsetHeight || 28;
    const first = Math.max(0, Math.floor(box.scrollTop / height) - SPARE);
    const last = Math.ceil((box.scrollTop + box.clientHeight) / height) + SPARE;
    setView((old) => (old.first === first && old.last === last && old.height === height ? old : { first, last, height }));
  }, []);

  useLayoutEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(scroller.current!);
    watch.observe(probe.current!);
    return () => watch.disconnect();
  }, [measure]);

  /** Scrolls only when the row is out of sight. */
  const reveal = (index: number, centre = false): void => {
    const box = scroller.current!;
    const top = index * view.height;
    const bottom = top + view.height;
    if (top >= box.scrollTop && bottom <= box.scrollTop + box.clientHeight) return;
    if (centre) box.scrollTop = top - box.clientHeight / 2;
    else box.scrollTop = top < box.scrollTop ? top - view.height : bottom - box.clientHeight + view.height;
  };

  return { scroller, probe, onScroll: measure, reveal, height: view.height, first: Math.min(view.first, count), last: Math.min(view.last, count) };
}
