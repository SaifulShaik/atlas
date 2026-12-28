import { useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { fromDay } from '../../../shared/dates.ts';
import { partOn, sideBySide, whatIsOn, type CalendarWorld, type Thing } from '../../../shared/schedule.ts';
import { clock, DAY_MINUTES, minutesOf } from '../../../shared/times.ts';
import { cx } from '../../lib/cx.ts';
import { longDate } from '../../lib/time.ts';
import { usePendingTicks } from '../../store/calendar.ts';
import { A } from '../../ui/index.ts';
import { AllDay } from './AllDay.tsx';
import { Block, SHORTEST } from './Block.tsx';
import css from './calendar.module.css';
import { NowLine } from './NowLine.tsx';
import { useDraft, withDraft, type Draft } from './useDraft.ts';
import { timeText } from './words.ts';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });

interface GridProps {
  world: CalendarWorld;
  days: string[];
  onOpen: (thing: Thing) => void;
  onAdd: (day: string, start: number) => void;
  onMove: (draft: Draft) => Promise<unknown>;
  onTick: (thing: Extract<Thing, { kind: 'step' }>, done: boolean) => void;
}

/** One to seven days next to each other, from midnight to midnight. */
export function Grid({ world, days, onOpen, onAdd, onMove, onTick }: GridProps) {
  const box = useRef<HTMLDivElement>(null);
  const tools = useDraft(box, days, onMove);
  const pendingOf = usePendingTicks();
  const { today } = world;
  const known = useMemo(() => days.map((day) => whatIsOn(world, day)), [world, days]);
  const columns = days.map((day, i) => {
    const things = withDraft(known[i]!, day, tools.draft).map((thing) => (thing.kind === 'step' ? { ...thing, done: pendingOf(thing.step, thing.day) ?? thing.done } : thing));
    const timed = things.filter(({ start }) => start !== null);
    const places = sideBySide(
      timed.map((thing) => {
        const { from, to } = partOn(thing, day)!;
        return { from, to: Math.max(to ?? 0, from + SHORTEST) };
      }),
    );
    return { day, whole: things.filter(({ start }) => start === null), timed, places };
  });

  // Opens near the time it is now, or in the morning.
  useLayoutEffect(() => {
    const view = box.current!;
    const minute = days.includes(today) ? Math.max(0, minutesOf(new Date()) - 120) : 6 * 60;
    const column = view.querySelector<HTMLElement>('[data-day]')!;
    view.scrollTop = (minute / DAY_MINUTES) * column.offsetHeight;
    const now = view.querySelector<HTMLElement>(`[data-day="${today}"]`);
    if (now && view.scrollWidth > view.clientWidth) view.scrollLeft = now.offsetLeft - now.offsetWidth / 2;
  }, []);

  const add = (event: MouseEvent<HTMLElement>, day: string): void => {
    if (event.target !== event.currentTarget || tools.wasDragged()) return;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    onAdd(day, Math.floor((((event.clientY - top) / height) * DAY_MINUTES) / 30) * 30);
  };

  const { draft } = tools;
  return (
    <div ref={box} className={cx(css.scroll, days.length === 1 && css.single)} style={{ '--days': days.length } as Record<string, number>}>
      <div className={css.heads}>
        <span className={css.corner} />
        {columns.map(({ day, whole }) => (
          <div key={day} className={cx(css.head, day === today && css.today)}>
            {days.length > 1 && (
              <A to={{ view: 'calendar', mode: 'day', at: day }} aria-label={`${longDate(day)}${day === today ? ', today' : ''}`}>
                {weekday.format(fromDay(day))} <strong>{Number(day.slice(-2))}</strong>
              </A>
            )}
            {whole.length > 0 && <AllDay things={whole} few={days.length === 1 ? 12 : 3} onOpen={onOpen} onTick={day <= today ? onTick : null} />}
          </div>
        ))}
      </div>
      <div className={css.hours}>
        <div className={css.clock} aria-hidden>
          {HOURS.map((hour) => (
            <span key={hour}>{hour > 0 && clock(hour * 60)}</span>
          ))}
        </div>
        {columns.map(({ day, timed, places }) => (
          <div key={day} className={css.column} data-day={day} role="group" aria-label={longDate(day)} onClick={(event) => add(event, day)}>
            {timed.map((thing, i) => (
              <Block key={thing.key} {...{ thing, day, tools }} place={places[i]!} onOpen={() => onOpen(thing)} onTick={thing.kind === 'step' && thing.day <= today ? (done) => onTick(thing, done) : null} />
            ))}
            {day === today && <NowLine />}
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">
        {draft && !draft.busy && `${draft.thing.title}: ${longDate(draft.day)}, ${timeText({ start: draft.start, end: draft.length === null ? null : draft.start! + draft.length })}. Enter saves, Escape puts it back.`}
      </p>
    </div>
  );
}
