import { useMemo } from 'react';
import { addDays } from '../../../shared/dates.ts';
import { whatIsOn, type CalendarWorld } from '../../../shared/schedule.ts';
import { DAY_NAMES, WEEK } from '../../../shared/repeats.ts';
import { cx } from '../../lib/cx.ts';
import { longDate, weekStart } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { A } from '../../ui/index.ts';
import css from './calendar.module.css';

/** All weeks that touch the month of this day. */
export function monthDays(day: string): string[] {
  const first = `${day.slice(0, 8)}01`;
  const days: string[] = [];
  for (let next = weekStart(first); next < first || next.slice(0, 7) === day.slice(0, 7) || days.length % 7; next = addDays(next, 1)) days.push(next);
  return days;
}

const FEW = 3;

/** To see where something is, and to jump there. Steps of the routine would fill every day, so they are left out. */
export function Month({ world, day }: { world: CalendarWorld; day: string }) {
  const cells = useMemo(() => monthDays(day).map((one) => ({ day: one, things: whatIsOn(world, one).filter((thing) => thing.kind !== 'step' && thing.day === one) })), [world, day]);
  return (
    <div className={css.month}>
      <div className={css.names} aria-hidden>
        {WEEK.map((one) => (
          <span key={one}>{DAY_NAMES[one]}</span>
        ))}
      </div>
      <ul>
        {cells.map(({ day: one, things }) => (
          <li key={one} className={cx(one.slice(0, 7) !== day.slice(0, 7) && css.outside)}>
            <A to={{ view: 'calendar', mode: 'day', at: one }} aria-label={`${longDate(one)}, ${things.length ? plural(things.length, 'thing') : 'nothing'}`} aria-current={one === world.today ? 'date' : undefined}>
              <strong>{Number(one.slice(-2))}</strong>
              {things.length > 0 && <em>{things.length}</em>}
              {things.slice(0, FEW).map((thing) => (
                <span key={thing.key}>{thing.title}</span>
              ))}
              {things.length > FEW && <small>{things.length - FEW} more</small>}
            </A>
          </li>
        ))}
      </ul>
    </div>
  );
}
