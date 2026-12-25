import { keyLabels, spokenKeys } from '../lib/keys.ts';
import css from './bits.module.css';

/** Shows a shortcut such as "mod+k" the way this computer writes it. */
export function Kbd({ keys }: { keys: string }) {
  return (
    <span className={css.kbd}>
      <span className="sr-only">{spokenKeys(keys)}</span>
      {keyLabels(keys).map((key) => (
        <kbd key={key} aria-hidden>
          {key}
        </kbd>
      ))}
    </span>
  );
}
