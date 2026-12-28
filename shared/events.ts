import type { NoteMeta, NotePath, Settings } from './types.ts';
import { addDays, daysBetween } from './dates.ts';
import { dayOf, flagOf, isOfType, readDate, sameName, textOf, type Change, type Props } from './records.ts';
import { comesOn, readRepeat, repeatText, shiftDays, type Repeat } from './repeats.ts';
import { clock, lengthTo, readTime } from './times.ts';

/** Something on a day. One note each, with `type: event` at its top. */
export interface CalendarEvent {
  path: NotePath;
  title: string;
  /** The first day, for one that comes again. */
  date: string;
  /** Minutes since midnight. Null is the whole day. */
  start: number | null;
  /** Minutes until it ends. It can go on after midnight. */
  length: number | null;
  place: string | null;
  people: string[];
  /** Its note, or the note it names, holds what was said. */
  meeting: boolean;
  /** Name of another note for that, as it is written in the link. */
  notes: string | null;
  repeat: Repeat | null;
  /** The last day it may come. */
  until: string | null;
  /** Days on which it does not come. */
  except: string[];
}

const TYPE = 'event';

function listOf(props: Props, name: string): string[] {
  const value = Object.entries(props).find(([key]) => sameName(key) === name)?.[1];
  const items: unknown[] = Array.isArray(value) ? value.flat(2) : typeof value === 'string' ? value.split(',') : value instanceof Date ? [value.toISOString()] : [];
  return items.flatMap((item) => (typeof item === 'string' || typeof item === 'number' ? String(item).replace(/\s+/g, ' ').trim() || [] : []));
}

/** "[[Notes|with Ana]]" names "Notes". YAML reads the same without quotes as a list in a list. */
const linkOf = (props: Props, name: string): string | null => {
  const text = listOf(props, name)[0] ?? '';
  const written = Object.entries(props).find(([key]) => sameName(key) === name)?.[1];
  const target = /^\[\[([^\]|#]+)/.exec(text)?.[1] ?? (Array.isArray(written) && Array.isArray(written[0]) ? text.replace(/[|#].*$/, '') : null);
  return target?.trim() || null;
};

/** The day in a file name only keeps names apart. */
export const eventTitle = (title: string): string => title.replace(/\s+\d{4}-\d{2}-\d{2}(?: \d+)?$/, '') || title;

function toEvent({ path, title, props }: NoteMeta): CalendarEvent | null {
  const date = dayOf(props, 'date', 'day');
  if (date === null) return null;
  const start = readTime(textOf(props, 'start', 'time') ?? '');
  const end = readTime(textOf(props, 'end') ?? '');
  const notes = linkOf(props, 'meeting') ?? linkOf(props, 'notes');
  return {
    path,
    title: eventTitle(title),
    date,
    start,
    length: start === null || end === null ? null : lengthTo(start, end) || null,
    place: textOf(props, 'place', 'where'),
    people: listOf(props, 'people').map((name) => name.replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, '$1')),
    meeting: flagOf(props, 'meeting') || notes !== null,
    notes,
    repeat: readRepeat(textOf(props, 'repeat', 'repeats') ?? ''),
    until: dayOf(props, 'until'),
    except: listOf(props, 'except').flatMap((text) => readDate(text) ?? []),
  };
}

const isEvent = (note: NoteMeta, settings: Pick<Settings, 'folders'>): boolean => isOfType(note, TYPE, settings);

/** Every event with a day, wherever its note lies. */
export const readEvents = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): CalendarEvent[] => [...notes].filter((note) => isEvent(note, settings)).flatMap((note) => toEvent(note) ?? []);

/** Events that cannot be shown, because their day is missing or makes no sense. */
export const withoutDay = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): NoteMeta[] => [...notes].filter((note) => isEvent(note, settings) && toEvent(note) === null);

/** Whether it begins on this day. */
export function isOn({ date, repeat, until, except }: CalendarEvent, day: string): boolean {
  if (repeat === null) return day === date;
  return comesOn(repeat, date, day) && (until === null || day <= until) && !except.includes(day);
}

/** What the form of an event holds. */
export interface EventPlan {
  title: string;
  date: string;
  start: number | null;
  length: number | null;
  place: string | null;
  people: string[];
  meeting: boolean;
  repeat: Repeat | null;
  until: string | null;
}

/** Properties for the note. A link to a note with what was said stays as it is. */
export function eventProps({ date, start, length, place, people, meeting, repeat, until }: Omit<EventPlan, 'title'>, before?: CalendarEvent): Change {
  return {
    date,
    start: start === null ? null : clock(start),
    end: start === null || length === null ? null : clock(start + length),
    place,
    people: people.length ? people : null,
    meeting: before?.notes ? undefined : meeting || null,
    repeat: repeat === null ? null : repeatText(repeat),
    until: repeat === null ? null : until,
  };
}

/** New times for an event that is moved from `day`, where it was seen. */
export interface Move {
  day: string;
  start: number | null;
  length: number | null;
}

/** Moves every time it comes. Its days of the week, its end and the days without it move along. */
export function moveAll(event: CalendarEvent, day: string, move: Move): Change {
  const by = daysBetween(day, move.day);
  const { repeat, until, except } = event;
  const times: Change = { start: move.start === null ? null : clock(move.start), end: move.start === null || move.length === null ? null : clock(move.start + move.length) };
  if (!by) return times;
  const moved = Array.isArray(repeat) ? shiftDays(repeat, by) : repeat;
  return {
    ...times,
    date: addDays(event.date, by),
    repeat: moved === null ? undefined : repeatText(moved),
    until: until === null ? undefined : addDays(until, by),
    except: except.length ? except.map((one) => addDays(one, by)) : undefined,
  };
}

/** What the form says, for every time it comes. The form shows the day somebody looked at, so the first day moves by as much. */
export function editAll(event: CalendarEvent, day: string, plan: Omit<EventPlan, 'title'>): Change {
  const change = eventProps(plan, event);
  if (event.repeat === null) return change;
  const moved = moveAll(event, day, { day: plan.date, start: plan.start, length: plan.length });
  const stays = plan.repeat !== null && repeatText(plan.repeat) === repeatText(event.repeat);
  return {
    ...change,
    date: moved.date ?? event.date,
    // Days that were chosen in the form count as they are.
    repeat: (stays && moved.repeat) || change.repeat,
    until: (plan.until === event.until && moved.until) || change.until,
    except: moved.except,
  };
}

/** Leaves out one day. */
export const leaveOut = ({ except }: CalendarEvent, day: string): Change => ({ except: [...new Set([...except, day])].sort() });
