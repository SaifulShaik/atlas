export const APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const SYMBOLS: Record<string, string> = APPLE
  ? { mod: '⌘', alt: '⌥', shift: '⇧', ctrl: '⌃', enter: '↵', escape: 'Esc', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', backspace: '⌫' }
  : { mod: 'Ctrl', alt: 'Alt', shift: 'Shift', ctrl: 'Ctrl', enter: 'Enter', escape: 'Esc', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', backspace: 'Backspace' };

/** "mod+shift+k" becomes ["⌘", "⇧", "K"] on a Mac and ["Ctrl", "Shift", "K"] elsewhere. */
export const keyLabels = (keys: string): string[] => keys.split('+').map((key) => SYMBOLS[key] ?? (key.length === 1 ? key.toUpperCase() : key));

/** The same shortcut in words, for screen readers. */
export const spokenKeys = (keys: string): string =>
  keys
    .split('+')
    .map((key) => (key === 'mod' ? (APPLE ? 'Command' : 'Control') : key === 'alt' ? (APPLE ? 'Option' : 'Alt') : key))
    .join(' ');

export function matchesKeys(event: KeyboardEvent, keys: string): boolean {
  const parts = keys.split('+');
  const key = parts.pop()!;
  const mod = parts.includes('mod');
  const ctrl = parts.includes('ctrl') || (mod && !APPLE);
  const meta = mod && APPLE;
  if (event.ctrlKey !== ctrl || event.metaKey !== meta) return false;
  if (event.altKey !== parts.includes('alt') || event.shiftKey !== parts.includes('shift')) return false;
  // With Option or Shift held, `key` holds another character, so compare the physical key too.
  return event.key.toLowerCase() === key || event.code.toLowerCase() === `key${key}` || event.code.toLowerCase() === `digit${key}`;
}

const NO_TEXT = /^(?:checkbox|radio|button|submit|reset|file|range|color)$/;
const isInput = (target: EventTarget | null): target is HTMLInputElement => target instanceof HTMLInputElement;

/** True while the focus is somewhere text goes. */
export function isWriting(target: EventTarget | null): boolean {
  if (isInput(target)) return !NO_TEXT.test(target.type);
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
}

/** True where letters or arrows already do something, so single keys must not trigger anything else. */
export const isTyping = (target: EventTarget | null): boolean => isWriting(target) || target instanceof HTMLSelectElement || (isInput(target) && /^(?:radio|range)$/.test(target.type));
