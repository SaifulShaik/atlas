import { CalendarDays, CreditCard, Square } from 'lucide-react';
import { useState } from 'react';
import type { Thing } from '../../../shared/schedule.ts';
import { cx } from '../../lib/cx.ts';
import { Button, Check, NoteLink } from '../../ui/index.ts';
import css from './calendar.module.css';
import { detailOf, kindText, spoken } from './words.ts';

interface AllDayProps {
  things: Thing[];
  /** How many to show before "more". */
  few: number;
  onTick: ((thing: Extract<Thing, { kind: 'step' }>, done: boolean) => void) | null;
  onOpen: (thing: Thing) => void;
}

const ICON = { event: CalendarDays, task: Square, payment: CreditCard };

/** What has a day but no time: whole-day events, rules, tasks and payments. Each says what it is. */
export function AllDay({ things, few, onTick, onOpen }: AllDayProps) {
  const [all, setAll] = useState(false);
  const shown = all ? things : things.slice(0, few);
  return (
    <ul className={css.chips}>
      {shown.map((thing) => {
        const Icon = thing.kind === 'step' ? null : ICON[thing.kind];
        const words = (
          <>
            <small>{kindText(thing)}</small> {[thing.title, thing.kind === 'step' ? null : detailOf(thing)].filter(Boolean).join(', ')}
          </>
        );
        return (
          <li key={thing.key} className={cx(css.chip, css[thing.kind], thing.kind === 'step' && thing.done && css.done)}>
            {thing.kind === 'step' && onTick && <Check label={`Done: ${thing.title}`} checked={thing.done} onChange={(event) => onTick(thing, event.target.checked)} />}
            {Icon && <Icon size={13} strokeWidth={1.75} aria-hidden />}
            {thing.kind === 'event' || thing.kind === 'step' ? (
              <button type="button" title={spoken(thing)} onClick={() => onOpen(thing)}>
                {words}
              </button>
            ) : (
              <NoteLink path={thing.path} line={thing.kind === 'task' ? thing.task.line : undefined} title={spoken(thing)}>
                {words}
              </NoteLink>
            )}
          </li>
        );
      })}
      {things.length > few && (
        <li>
          <Button variant="quiet" size="small" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `${things.length - few} more`}
          </Button>
        </li>
      )}
    </ul>
  );
}
