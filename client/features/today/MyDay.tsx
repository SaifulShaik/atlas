import { addDays } from '../../../shared/dates.ts';
import { startsIn } from '../../../shared/routines.ts';
import { whatIsOn, type Thing } from '../../../shared/schedule.ts';
import { clock } from '../../../shared/times.ts';
import { cx } from '../../lib/cx.ts';
import { attempt } from '../../store/actions.ts';
import { tickStep, useCalendar, usePendingTicks } from '../../store/calendar.ts';
import { A, Check, NoteLink, Section } from '../../ui/index.ts';
import css from './today.module.css';

type Shown = Extract<Thing, { kind: 'event' | 'step' }>;

/** The routine of the day to tick, and the events between its steps. Tasks and payments have their own places here. */
export function MyDay({ now }: { now: string }) {
  const world = useCalendar(now);
  const pendingOf = usePendingTicks();
  const things = whatIsOn(world, now)
    .filter((thing): thing is Shown => thing.kind === 'event' || thing.kind === 'step')
    // What began yesterday evening and is ticked there does not need a second row.
    .filter((thing) => thing.kind === 'event' || thing.day === now);
  const next = world.routines.flatMap((routine) => startsIn(routine, now) ?? []).sort((a, b) => a - b)[0];
  if (!things.length && next === undefined) return null;
  return (
    <Section title="Your day" action={<A to={{ view: 'calendar', mode: 'day' }}>Open the calendar</A>}>
      {next !== undefined && (
        <p className={css.soon}>
          Your routine <A to={{ view: 'calendar', mode: 'day', at: addDays(now, next) }}>starts {next === 1 ? 'tomorrow' : `in ${next} days`}</A>.
        </p>
      )}
      {things.length > 0 && (
        <ul className={css.mine}>
          {things.map((thing) => {
            const done = thing.kind === 'step' && (pendingOf(thing.step, now) ?? thing.done);
            const time = <span className={css.time}>{thing.start === null ? (thing.kind === 'event' ? 'All day' : 'Any time') : thing.day < now ? 'Since yesterday' : clock(thing.start)}</span>;
            const small = thing.kind === 'step' ? thing.step.amount : [thing.event.meeting ? 'Meeting' : 'Event', thing.event.place].filter(Boolean).join(' · ');
            return (
              <li key={thing.key} className={cx(done && css.kept)}>
                {thing.kind === 'step' ? (
                  <label>
                    <Check label={thing.title} checked={done} onChange={(event) => void attempt(() => tickStep(thing.step, now, event.target.checked))} />
                    {time}
                    <strong>{thing.title}</strong>
                  </label>
                ) : (
                  <span className={css.eventRow}>
                    {time}
                    <NoteLink path={thing.path}>{thing.title}</NoteLink>
                  </span>
                )}
                {small && <small>{small}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
