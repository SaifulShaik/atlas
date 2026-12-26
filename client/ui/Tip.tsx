import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { keyLabels } from '../lib/keys.ts';
import css from './tip.module.css';
import { place, topLayer } from './place.ts';

interface TipProps {
  text: string;
  keys?: string;
  side?: 'top' | 'bottom' | 'right';
  /** One element that can take pointer and focus events, such as a button. */
  children: ReactElement<{
    onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
    onPointerLeave?: (event: PointerEvent<HTMLElement>) => void;
    onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
    onFocus?: (event: FocusEvent<HTMLElement>) => void;
    onBlur?: (event: FocusEvent<HTMLElement>) => void;
  }>;
}

/** After one tooltip was shown, the next one appears at once. */
let warmUntil = 0;

/** A small label for icon buttons. It repeats the accessible name, so screen readers skip it. */
export function Tip({ text, keys, side = 'bottom', children }: TipProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef(0);
  const floating = useRef<HTMLDivElement>(null);

  const show = (element: HTMLElement, delay: number): void => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(element), delay);
  };
  const hide = (): void => {
    clearTimeout(timer.current);
    if (anchor) warmUntil = Date.now() + 400;
    setAnchor(null);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!anchor) return;
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setAnchor(null);
    };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [anchor]);
  useLayoutEffect(() => {
    if (anchor && floating.current) place(anchor.getBoundingClientRect(), floating.current, { side, align: 'center' });
  }, [anchor, side]);

  const { props } = children;
  return (
    <>
      {cloneElement(children, {
        onPointerEnter: (event) => {
          props.onPointerEnter?.(event);
          if (event.pointerType === 'mouse') show(event.currentTarget, Date.now() < warmUntil ? 0 : 450);
        },
        onPointerLeave: (event) => {
          props.onPointerLeave?.(event);
          hide();
        },
        onPointerDown: (event) => {
          props.onPointerDown?.(event);
          hide();
        },
        onFocus: (event) => {
          props.onFocus?.(event);
          if (event.currentTarget.matches(':focus-visible')) show(event.currentTarget, 0);
        },
        onBlur: (event) => {
          props.onBlur?.(event);
          hide();
        },
      })}
      {anchor?.isConnected &&
        createPortal(
          <div ref={floating} className={css.tip} aria-hidden>
            {text}
            {keys && (
              <span className={css.keys}>
                {keyLabels(keys).map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            )}
          </div>,
          topLayer(),
        )}
    </>
  );
}
