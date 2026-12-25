import { useId } from 'react';
import type { Area } from '../../../shared/types.ts';
import { cx } from '../../lib/cx.ts';
import { Check, Dot } from '../../ui/index.ts';
import css from './welcome.module.css';

interface Props {
  area: Area;
  on: boolean;
  /** Name the area gets back when the field is left empty. */
  fallback: string;
  problem: string | null;
  onNear: () => void;
  onChange: (change: { on?: boolean; name?: string }) => void;
}

/** One area: keep it or not, and what it is called. */
export function AreaChoice({ area, on, fallback, problem, onNear, onChange }: Props) {
  const id = useId();
  return (
    <li className={cx(css.area, !on && css.off)} onPointerEnter={onNear} onFocus={onNear}>
      <Check label={`Use ${area.name.trim() || fallback}`} checked={on} onChange={(event) => onChange({ on: event.target.checked })} />
      <Dot hue={on ? area.hue : null} />
      <input
        className={css.name}
        aria-label={`Name of the area ${fallback}`}
        aria-describedby={id}
        aria-invalid={!!problem}
        value={area.name}
        disabled={!on}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange({ name: event.target.value })}
        onBlur={() => onChange({ name: area.name.trim() || fallback })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onChange({ name: fallback });
          // Enter keeps the name. Only the button starts the set-up.
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
      <p id={id} className={css.purpose} role={problem ? 'alert' : undefined} data-wrong={problem ? true : undefined}>
        {problem ?? area.purpose}
      </p>
    </li>
  );
}
