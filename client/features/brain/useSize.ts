import { useLayoutEffect, useState, type RefObject } from 'react';

/** Size of an element in CSS pixels. Zero before it is on screen. */
export function useSize(element: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const read = (): void => setSize({ width: element.current!.clientWidth, height: element.current!.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, [element]);
  return size;
}
