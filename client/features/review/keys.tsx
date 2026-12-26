import { useEffect, useRef } from 'react';
import { isTyping, matchesKeys } from '../../lib/keys.ts';
import { useUi } from '../../store/ui.ts';
import { Kbd } from '../../ui/index.ts';
import css from './review.module.css';

/** Shown next to a button. Its name stays clean, and aria-keyshortcuts tells screen readers. */
export const Key = ({ name }: { name: string }) => (
  <span aria-hidden className={css.key}>
    <Kbd keys={name} />
  </span>
);

/** Single keys work everywhere on the page except in fields and while a window is open. */
export function useKeys(keys: Record<string, () => void>): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      const { dialog, palette, capture, run } = useUi.getState();
      if (event.defaultPrevented || event.isComposing || dialog || palette || capture || run) return;
      for (const [wanted, act] of Object.entries(latest.current)) {
        if (!matchesKeys(event, wanted) || (isTyping(event.target) && !wanted.startsWith('mod+'))) continue;
        event.preventDefault();
        act();
        return;
      }
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}
