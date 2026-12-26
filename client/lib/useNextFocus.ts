import { useLayoutEffect, useRef, type FocusEvent } from 'react';

/** When the row with the focus goes away, the next one takes it. So a list can be worked through with the keyboard. */
export function useNextFocus(row: string, control: string) {
  const list = useRef<HTMLDivElement>(null);
  const at = useRef(-1);
  const rows = (): HTMLElement[] => [...(list.current?.querySelectorAll<HTMLElement>(row) ?? [])];
  useLayoutEffect(() => {
    if (at.current < 0 || document.activeElement !== document.body) return;
    const left = rows();
    left[Math.min(at.current, left.length - 1)]?.querySelector<HTMLElement>(control)?.focus();
  });
  return {
    ref: list,
    onFocus: (event: FocusEvent) => {
      at.current = rows().findIndex((one) => one.contains(event.target));
    },
    // Not called for a row that is taken away, only when someone leaves it.
    onBlur: () => {
      at.current = -1;
    },
  };
}
