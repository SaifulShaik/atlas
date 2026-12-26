import { Check as CheckIcon, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, cloneElement } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.ts';
import css from './menu.module.css';
import { Kbd } from './Kbd.tsx';
import { place, topLayer, type PlaceOptions } from './place.ts';

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  /** Shown before the label instead of an icon, such as an area dot. */
  leading?: ReactNode;
  keys?: string;
  /** A quiet word at the end, such as the kind of a workspace. */
  detail?: string;
  /** Shows a tick, for menus that pick one of several. */
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  run: () => unknown;
}

/** Use "-" for a line and { heading } for a small title. */
export type MenuEntry = MenuItem | '-' | { heading: string } | false | null | undefined;

interface MenuListProps extends PlaceOptions {
  label: string;
  entries: MenuEntry[];
  anchor: DOMRect;
  onClose: () => void;
}

/** The open menu. Use <Menu> for a button, or this directly for right-click menus. */
export function MenuList({ label, entries, anchor, onClose, side, align }: MenuListProps) {
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });

  useLayoutEffect(() => {
    const before = document.activeElement;
    place(anchor, list.current!, { side, align });
    const items = list.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)');
    (list.current!.querySelector<HTMLElement>('[aria-checked=true]') ?? items[0])?.focus({ preventScroll: true });
    return () => {
      // Give focus back, unless the chosen action already moved it.
      if (before instanceof HTMLElement && (document.activeElement === document.body || !document.activeElement)) before.focus();
    };
  }, []);

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      if (!list.current?.contains(event.target as Node)) onClose();
    };
    addEventListener('pointerdown', outside, true);
    addEventListener('blur', onClose);
    addEventListener('resize', onClose);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('blur', onClose);
      removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent): void => {
    const items = [...list.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const move = (index: number): void => items[(index + items.length) % items.length]?.focus();
    event.stopPropagation();
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at < 0 ? -1 : at - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(-1);
    else if (event.key === 'Escape' || event.key === 'Tab') onClose();
    else if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase(), at: now };
      const order = [...items.slice(at + (typed.current.text.length === 1 ? 1 : 0)), ...items];
      order.find((item) => item.textContent?.trim().toLowerCase().startsWith(typed.current.text))?.focus();
      return;
    } else return;
    event.preventDefault();
  };

  return createPortal(
    <div ref={list} role="menu" aria-label={label} className={css.menu} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
      {entries.map((entry, index) => {
        if (!entry) return null;
        if (entry === '-') return <div key={index} role="separator" className={css.line} />;
        if ('heading' in entry) {
          return (
            <div key={index} role="presentation" className={css.heading}>
              {entry.heading}
            </div>
          );
        }
        const { label: text, icon: Icon, leading, keys, detail, checked, danger, disabled, run } = entry;
        return (
          <button
            key={index}
            type="button"
            role={checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={checked}
            tabIndex={-1}
            disabled={disabled}
            className={cx(css.item, danger && css.danger)}
            onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              onClose();
              void run();
            }}
          >
            {leading ?? (Icon && <Icon size={16} strokeWidth={1.75} aria-hidden />)}
            <span>{text}</span>
            {detail && <small>{detail}</small>}
            {checked && <CheckIcon size={15} strokeWidth={2} aria-hidden />}
            {keys && <Kbd keys={keys} />}
          </button>
        );
      })}
    </div>,
    topLayer(),
  );
}

interface MenuProps extends PlaceOptions {
  label: string;
  entries: MenuEntry[] | (() => MenuEntry[]);
  /** The button that opens the menu. */
  children: ReactElement<{ onClick?: unknown; 'aria-expanded'?: boolean; 'aria-haspopup'?: 'menu' }>;
}

export function Menu({ label, entries, children, side, align }: MenuProps) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      {cloneElement(children, {
        'aria-haspopup': 'menu',
        'aria-expanded': !!anchor,
        onClick: (event: { currentTarget: HTMLElement }) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor((open) => (open ? null : rect));
        },
      })}
      {anchor && <MenuList {...{ label, anchor, side, align }} entries={typeof entries === 'function' ? entries() : entries} onClose={() => setAnchor(null)} />}
    </>
  );
}
