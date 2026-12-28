import type { NoteMeta, NotePath, Settings, Task } from './types.ts';
import { addDays, daysBetween, toDay } from './dates.ts';
import { isOn, type CalendarEvent } from './events.ts';
import { inFolder } from './paths.ts';
import { stepKey, stepsOn, type Routine, type Step } from './routines.ts';
import { upcomingReminders, type Reminder, type Subscription } from './subscriptions.ts';
import { DAY_MINUTES, momentOf, minutesOf } from './times.ts';

/** Everything the calendar is made of. It is worked out from the notes, and nothing here changes them. */
export interface CalendarWorld {
  events: CalendarEvent[];
  routines: Routine[];
  /** Keys of the steps done on each day, see `ticksByDay()`. */
  ticks: ReadonlyMap<string, ReadonlySet<string>>;
  /** Open tasks with a day, by day. */
  tasks: ReadonlyMap<string, Task[]>;
  subs: Subscription[];
  today: string;
}

interface Base {
  /** The same as long as it is the same thing on the same day. */
  key: string;
  title: string;
  /** The day it begins on. */
  day: string;
  /** Minutes since midnight of that day. Null has no time. The end can be after the next midnight. */
  start: number | null;
  end: number | null;
  path: NotePath;
}

/** One thing on one day. */
export type Thing = Base & ({ kind: 'event'; event: CalendarEvent } | { kind: 'step'; step: Step; done: boolean } | { kind: 'task'; task: Task } | { kind: 'payment'; reminder: Reminder });

export const allSteps = ({ routines }: Pick<CalendarWorld, 'routines'>): Step[] => routines.flatMap(({ steps }) => steps);

/** Open tasks with a day, without the examples in templates. */
export function tasksByDay(notes: Iterable<NoteMeta>, { folders }: Pick<Settings, 'folders'>): Map<string, Task[]> {
  const days = new Map<string, Task[]>();
  for (const { path, tasks } of notes) {
    if (!tasks.length || inFolder(path, folders.templates)) continue;
    for (const task of tasks) if (!task.done && task.due) days.set(task.due, [...(days.get(task.due) ?? []), task]);
  }
  return days;
}

const endOf = (start: number | null, length: number | null): number | null => (start === null || length === null ? null : start + length);

const eventsOn = ({ events }: Pick<CalendarWorld, 'events'>, day: string): Thing[] =>
  events.filter((event) => isOn(event, day)).map((event) => ({ kind: 'event', event, key: `event:${event.path}:${day}`, title: event.title, day, start: event.start, end: endOf(event.start, event.length), path: event.path }));

function routineOn(world: Pick<CalendarWorld, 'routines' | 'ticks'>, day: string): Thing[] {
  const all = allSteps(world);
  const done = world.ticks.get(day);
  return stepsOn(world.routines, day).map((step) => ({ kind: 'step', step, done: done?.has(stepKey(step, all)) ?? false, key: `step:${step.path}:${step.line}:${day}`, title: step.name, day, start: step.start, end: endOf(step.start, step.length), path: step.path }));
}

/** Payments, ends of trials and last days to cancel. Days that have passed hold none, because a payment rolls forward. */
function paymentsOn({ subs, today }: Pick<CalendarWorld, 'subs' | 'today'>, day: string): Thing[] {
  if (day < today) return [];
  return upcomingReminders(subs, { today, days: daysBetween(today, day), remindDays: 0 })
    .filter(({ date }) => date === day)
    .map((reminder) => ({ kind: 'payment', reminder, key: reminder.id, title: reminder.name, day, start: null, end: null, path: reminder.path }));
}

const byTime = (a: Thing, b: Thing): number => a.day.localeCompare(b.day) || (a.start ?? -1) - (b.start ?? -1) || (a.end ?? 0) - (b.end ?? 0) || a.title.localeCompare(b.title);

/** Everything on a day in the order of the clock, what has no time first. What began the evening before and goes on comes with it. */
export function whatIsOn(world: CalendarWorld, day: string): Thing[] {
  const before = addDays(day, -1);
  const late = [...eventsOn(world, before), ...routineOn(world, before)].filter(({ end }) => end !== null && end > DAY_MINUTES);
  const tasks = (world.tasks.get(day) ?? []).map((task): Thing => ({ kind: 'task', task, key: `task:${task.id}`, title: task.text, day, start: null, end: null, path: task.path }));
  return [...late, ...[...eventsOn(world, day), ...routineOn(world, day), ...paymentsOn(world, day), ...tasks].sort(byTime)];
}

/** The part of a thing that lies on one day, in minutes of that day. */
export function partOn({ day: begins, start, end }: Pick<Thing, 'day' | 'start' | 'end'>, day: string): { from: number; to: number | null } | null {
  if (start === null) return null;
  const shift = daysBetween(day, begins) * DAY_MINUTES;
  return { from: Math.max(0, start + shift), to: end === null ? null : Math.min(DAY_MINUTES, end + shift) };
}

/** How far to look for the next thing. */
const DAYS_AHEAD = 14;

/** The next event or step that begins after this moment and is not done. */
export function nextThing(world: CalendarWorld, now: Date): { thing: Thing; at: Date } | null {
  const today = toDay(now);
  for (let day = today; day <= addDays(today, DAYS_AHEAD); day = addDays(day, 1)) {
    const next = [...eventsOn(world, day), ...routineOn(world, day)]
      .flatMap((thing) => (thing.start === null || (thing.kind === 'step' && thing.done) ? [] : { thing, at: momentOf(day, thing.start) }))
      .filter(({ at }) => at > now)
      .sort((a, b) => a.at.getTime() - b.at.getTime() || a.thing.title.localeCompare(b.thing.title))[0];
    if (next) return next;
  }
  return null;
}

/** Minutes after the end of a step in which it can still be the one to do now. */
const LATE = 120;

/**
 * The step to do now: the last one that has begun and is not done, unless it is long over. `until` is when that
 * changes by itself, in minutes of today.
 */
export function stepNow(world: Pick<CalendarWorld, 'routines' | 'ticks'>, now: Date): { thing: Extract<Thing, { kind: 'step' }>; until: number } | null {
  const minutes = minutesOf(now);
  const open = routineOn(world, toDay(now)).flatMap((thing) => (thing.kind === 'step' && !thing.done && thing.start !== null && thing.start <= minutes ? { thing, until: (thing.end ?? thing.start) + LATE } : []));
  return open.filter(({ until }) => until > minutes).sort((a, b) => b.thing.start! - a.thing.start! || b.thing.step.line - a.thing.step.line)[0] ?? null;
}

/** The meetings of a day, in the order of the clock. */
export const meetingsOn = (world: Pick<CalendarWorld, 'events'>, day: string): Extract<Thing, { kind: 'event' }>[] => eventsOn(world, day).sort(byTime).flatMap((thing) => (thing.kind === 'event' && thing.event.meeting ? thing : []));

export interface Clash {
  step: Step;
  event: CalendarEvent;
  /** Days on which both want the same time. */
  days: string[];
}

/** Without an end, something still takes its minute. */
const span = ({ start, end }: Thing): [number, number] => [start!, Math.max(end ?? 0, start! + 1)];

/** Steps of a routine that want the same time as an event, in the `days` from its first day on. */
export function clashesOf(routine: Routine, events: CalendarEvent[], today: string, days = 28): Clash[] {
  const first = routine.starts !== null && routine.starts > today ? routine.starts : today;
  const found = new Map<string, Clash>();
  const timed = (things: Thing[]): Thing[] => things.filter(({ start }) => start !== null);
  for (let i = 0; i < days; i++) {
    const day = addDays(first, i);
    const own = timed(routineOn({ routines: [routine], ticks: new Map() }, day));
    if (!own.length) continue;
    for (const shift of [-1, 0, 1]) {
      const others = timed(eventsOn({ events }, addDays(day, shift)));
      for (const step of own) {
        for (const other of others) {
          const [from, to] = span(step);
          const [begins, ends] = span(other).map((minute) => minute + shift * DAY_MINUTES) as [number, number];
          if (step.kind !== 'step' || other.kind !== 'event' || from >= ends || begins >= to) continue;
          const key = `${step.step.line}\n${other.path}`;
          const clash = found.get(key) ?? { step: step.step, event: other.event, days: [] };
          if (!clash.days.includes(day)) clash.days.push(day);
          found.set(key, clash);
        }
      }
    }
  }
  return [...found.values()];
}

/** Where things stand side by side: the column of each one, and how many there are at that time. */
export function sideBySide(spans: { from: number; to: number }[]): { column: number; of: number }[] {
  const places = spans.map(() => ({ column: 0, of: 1 }));
  const order = spans.map((_, i) => i).sort((a, b) => spans[a]!.from - spans[b]!.from || spans[b]!.to - spans[a]!.to);
  let group: number[] = [];
  let ends: number[] = [];
  const close = (): void => {
    for (const i of group) places[i]!.of = ends.length;
    [group, ends] = [[], []];
  };
  for (const i of order) {
    const { from, to } = spans[i]!;
    if (ends.length && ends.every((end) => end <= from)) close();
    const free = ends.findIndex((end) => end <= from);
    const column = free < 0 ? ends.length : free;
    ends[column] = to;
    places[i]!.column = column;
    group.push(i);
  }
  close();
  return places;
}
