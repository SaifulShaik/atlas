import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

interface ComboboxOptions {
  /** One key for each choice, in the order on screen. */
  keys: string[];
  /** The text in the field. A new text starts at the first choice again. */
  query: string;
  onPick: (key: string, event: KeyboardEvent | MouseEvent) => void;
}

/**
 * A text field with a list of choices under it. The cursor stays in the field; arrows move the choice
 * and Enter picks it. The choice follows its key, so entries that arrive later do not move it.
 */
export function useCombobox({ keys, query, onPick }: ComboboxOptions) {
  const base = useId();
  const [state, setState] = useState<{ query: string; key: string | null }>({ query, key: null });
  const pointer = useRef({ x: -1, y: -1 });
  const chosen = state.query === query && state.key !== null ? keys.indexOf(state.key) : 0;
  const at = keys.length ? Math.max(chosen, 0) : -1;
  const idOf = (index: number): string => `${base}-${index}`;
  const choose = (index: number): void => setState({ query, key: keys[index] ?? null });

  useLayoutEffect(() => {
    if (at >= 0) document.getElementById(idOf(at))?.scrollIntoView({ block: 'nearest' });
  }, [at, query]);

  return {
    active: keys[at] ?? null,
    listId: `${base}-list`,
    input: {
      role: 'combobox',
      autoComplete: 'off',
      spellCheck: false,
      'aria-autocomplete': 'list' as const,
      'aria-expanded': true,
      'aria-controls': `${base}-list`,
      'aria-activedescendant': at < 0 ? undefined : idOf(at),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.nativeEvent.isComposing || !keys.length) return;
        const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key];
        if (step === undefined && event.key !== 'Enter') return;
        event.preventDefault();
        if (step === undefined) onPick(keys[at]!, event);
        else if (Math.abs(step) === 1) choose((at + step + keys.length) % keys.length);
        else choose(Math.min(Math.max(at + step, 0), keys.length - 1));
      },
    },
    option: (key: string) => {
      const index = keys.indexOf(key);
      return {
        id: idOf(index),
        role: 'option',
        'aria-selected': index === at,
        onPointerMove: (event: PointerEvent) => {
          // A list that changes under a resting pointer also sends this event.
          const { x, y } = pointer.current;
          if (event.clientX === x && event.clientY === y) return;
          pointer.current = { x: event.clientX, y: event.clientY };
          if (index !== at) choose(index);
        },
        // The field keeps the focus.
        onPointerDown: (event: PointerEvent) => event.preventDefault(),
        onMouseDown: (event: MouseEvent) => event.preventDefault(),
        onClick: (event: MouseEvent) => onPick(key, event),
      };
    },
  };
}
