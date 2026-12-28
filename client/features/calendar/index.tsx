import { ChevronLeft, ChevronRight, ListChecks, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, fromDay } from '../../../shared/dates.ts';
import { unreadable } from '../../../shared/records.ts';
import { withoutDay, type CalendarEvent } from '../../../shared/events.ts';
import type { Step } from '../../../shared/routines.ts';
import type { Thing } from '../../../shared/schedule.ts';
import { go, useRoute, type CalendarMode } from '../../app/router.ts';
import { load, store } from '../../lib/storage.ts';
import { weekStart } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { attempt } from '../../store/actions.ts';
import { editStep, moveEvent, tickStep, useCalendar, type Scope } from '../../store/calendar.ts';
import { tell } from '../../store/tidy.ts';
import { useNotes, useSettings } from '../../store/vault.ts';
import { A, Button, IconButton, NoteLink, Problem, Segments } from '../../ui/index.ts';
import css from './calendar.module.css';
import { EventForm } from './EventForm.tsx';
import { Grid } from './Grid.tsx';
import { Month } from './Month.tsx';
import { RoutinePage } from './RoutinePage.tsx';
import { ScopeDialog, type ScopeRequest } from './ScopeDialog.tsx';
import { StepForm } from './StepForm.tsx';
import type { Draft } from './useDraft.ts';
import { rangeText } from './words.ts';

type Shown = Exclude<CalendarMode, 'routine'>;

const MODES: { value: Shown; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];
const KEY = 'calendar';
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
/** A week needs room. */
const usual = (): Shown => (matchMedia('(max-width: 47.5rem)').matches ? 'day' : 'week');

export default function CalendarRoute() {
  const route = useRoute((state) => state.route);
  const now = useToday();
  const world = useCalendar(now);
  if (route.view !== 'calendar') return null;
  if (route.mode === 'routine') return <RoutinePage world={world} at={route.at} />;
  const mode = route.mode ?? load<Shown>(KEY, usual());
  return <CalendarView mode={MODES.some(({ value }) => value === mode) ? mode : usual()} day={route.at ?? now} world={world} />;
}

type Open = { kind: 'add'; day: string; start: number | null } | { kind: 'event'; event: CalendarEvent; day: string } | { kind: 'step'; step: Step } | null;

/** A month on, on its last day when it is shorter. */
function inMonths(day: string, count: number): string {
  const date = fromDay(`${day.slice(0, 8)}01`);
  date.setMonth(date.getMonth() + count);
  const first = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
  const same = `${first.slice(0, 8)}${day.slice(-2)}`;
  const last = addDays(first, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() - 1);
  return same < last ? same : last;
}

function CalendarView({ mode, day, world }: { mode: Shown; day: string; world: ReturnType<typeof useCalendar> }) {
  const now = world.today;
  const [open, setOpen] = useState<Open>(null);
  const [asking, setAsking] = useState<ScopeRequest | null>(null);
  const days = useMemo(() => (mode === 'day' ? [day] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i))), [mode, day]);
  const title = mode === 'month' ? monthName.format(fromDay(day)) : rangeText(days[0]!, days.at(-1)!);

  const show = (next: Shown, at = day): void => {
    store(KEY, next);
    go({ view: 'calendar', mode: next, at: at === now ? undefined : at });
  };
  const turn = (by: -1 | 1): void => show(mode, mode === 'month' ? inMonths(day, by) : addDays(day, by * days.length));

  const askScope = (verb: string, event: CalendarEvent, on: string): Promise<Scope | null> =>
    new Promise((resolve) =>
      setAsking({
        verb,
        title: event.title,
        day: on,
        answer: (scope) => {
          setAsking(null);
          resolve(scope);
        },
      }),
    );

  const move = async ({ thing, ...to }: Draft): Promise<void> => {
    if (thing.kind === 'step') await tell(editStep(thing.step, { ...thing.step, start: to.start, length: to.length }));
    if (thing.kind !== 'event') return;
    const scope = thing.event.repeat ? await askScope('Move', thing.event, thing.day) : 'all';
    if (scope) await tell(moveEvent(thing.event, thing.day, to, scope));
  };

  const openThing = (thing: Thing): void => {
    if (thing.kind === 'event') setOpen({ kind: 'event', event: thing.event, day: thing.day });
    if (thing.kind === 'step') setOpen({ kind: 'step', step: thing.step });
  };
  const close = (): void => setOpen(null);

  return (
    <div className={css.view}>
      <header className={css.top}>
        <h1>{title}</h1>
        <div className={css.turn}>
          <IconButton label={`Earlier ${mode}`} icon={ChevronLeft} onClick={() => turn(-1)} />
          <Button size="small" disabled={mode === 'month' ? day.slice(0, 7) === now.slice(0, 7) : days.includes(now)} onClick={() => show(mode, now)}>
            Today
          </Button>
          <IconButton label={`Later ${mode}`} icon={ChevronRight} onClick={() => turn(1)} />
        </div>
        <Segments label="Show" value={mode} options={MODES} onChange={(next) => show(next)} />
        <div className={css.actions}>
          <A to={{ view: 'calendar', mode: 'routine' }} className={css.routine}>
            <ListChecks size={16} strokeWidth={1.75} aria-hidden /> Your routine
          </A>
          <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'add', day, start: null })}>
            Add an event
          </Button>
        </div>
      </header>
      <Unread />
      {mode === 'month' ? (
        <Month world={world} day={day} />
      ) : (
        <Grid key={mode} world={world} days={days} onOpen={openThing} onAdd={(on, start) => setOpen({ kind: 'add', day: on, start })} onMove={move} onTick={(thing, done) => void attempt(() => tickStep(thing.step, thing.day, done))} />
      )}
      {open?.kind === 'add' && <EventForm day={open.day} start={open.start} askScope={askScope} onClose={close} />}
      {open?.kind === 'event' && <EventForm event={open.event} day={open.day} askScope={askScope} onClose={close} />}
      {open?.kind === 'step' && <StepForm step={open.step} path={open.step.path} linked onClose={close} />}
      {asking && <ScopeDialog {...asking} />}
    </div>
  );
}

/** Notes that would be missing without a word. */
function Unread() {
  const notes = useNotes();
  const settings = useSettings();
  const lost = useMemo(() => [...withoutDay(notes.values(), settings), ...unreadable(notes.values(), 'Events'), ...unreadable(notes.values(), 'Routines')], [notes, settings]);
  return lost.map(({ path, title, propsError }) => (
    <Problem key={path} action={<NoteLink path={path}>Open the note</NoteLink>}>
      "{title}" is missing here. {propsError ? 'The lines at its top cannot be read.' : 'It has no day, or one that does not exist.'}
    </Problem>
  ));
}
