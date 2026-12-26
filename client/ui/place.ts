export interface PlaceOptions {
  side?: 'top' | 'bottom' | 'right' | 'left';
  align?: 'start' | 'center' | 'end';
  gap?: number;
}

/** Where menus and tips go. An open dialog makes everything outside it unreachable, so they go inside it. */
export const topLayer = (): Element => [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body;

/** Puts a fixed element next to an anchor and keeps it inside the window, flipping sides if needed. */
export function place(anchor: DOMRect, floating: HTMLElement, { side = 'bottom', align = 'start', gap = 6 }: PlaceOptions = {}): void {
  const { offsetWidth: width, offsetHeight: height } = floating;
  const edge = 8;
  const room = {
    top: anchor.top - gap - edge,
    bottom: innerHeight - anchor.bottom - gap - edge,
    left: anchor.left - gap - edge,
    right: innerWidth - anchor.right - gap - edge,
  };
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
  const vertical = side === 'top' || side === 'bottom';
  const needed = vertical ? height : width;
  const final = room[side] < needed && room[opposite[side]] > room[side] ? opposite[side] : side;

  const along = (start: number, size: number, own: number): number =>
    align === 'start' ? start : align === 'end' ? start + size - own : start + (size - own) / 2;
  let x = vertical ? along(anchor.left, anchor.width, width) : final === 'right' ? anchor.right + gap : anchor.left - gap - width;
  let y = vertical ? (final === 'bottom' ? anchor.bottom + gap : anchor.top - gap - height) : along(anchor.top, anchor.height, height);
  x = Math.max(edge, Math.min(x, innerWidth - width - edge));
  y = Math.max(edge, Math.min(y, innerHeight - height - edge));
  floating.style.left = `${Math.round(x)}px`;
  floating.style.top = `${Math.round(y)}px`;
}
