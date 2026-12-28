import { createHash } from 'node:crypto';
import { addDays, fromDay, toDay } from '../../shared/dates.ts';
import { isOn, readEvents } from '../../shared/events.ts';
import { plainText } from '../../shared/parse.ts';
import { inFolder } from '../../shared/paths.ts';
import { readRoutines, stepKey, stepsOn } from '../../shared/routines.ts';
import { readSubscriptions, upcomingReminders } from '../../shared/subscriptions.ts';
import { ticksByDay } from '../../shared/ticks.ts';
import { clock } from '../../shared/times.ts';
import type { NoteMeta, Settings } from '../../shared/types.ts';

/** Something the phone should remind of. */
export interface Wanted {
  /** Workspace and a hash of what it is about. The same thing keeps its key, also when its note moves to another folder. */
  key: string;
  title: string;
  /** The day it is about. */
  date: string;
  /** The first day to ring. It can be in the past when the date is close. */
  from: string;
  /** Its own time of day, as HH:MM. Everything else rings at the time from the settings. */
  at?: string;
}

/** How far ahead the phone knows. After that it needs Atlas once more. */
export const DAYS_AHEAD = 60;
/** A routine comes every day, so a week of it is enough. More would push the payments out of the list. */
export const ROUTINE_DAYS = 7;
/** Phones get slow with long lists, and nobody reads them. The soonest ones count. */
export const MOST = 300;

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const sayDay = (day: string): string => dayMonth.format(fromDay(day));
/** One line of plain words, whatever somebody wrote in a note. */
const oneLine = (text: string): string => text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().slice(0, 200);

export interface WantedOptions {
  settings: Settings;
  /** Id of the workspace, so that two of them can share a list on the phone. */
  workspace: string;
  today: string;
  /** Dated tasks as well as subscriptions. */
  tasks: boolean;
  /** Steps of a routine that have a time. */
  routine?: boolean;
  events?: boolean;
}

/** Payments, ends of trials, last days to cancel and, if wished, tasks with a date, events and steps of a routine. The soonest first. */
export function wantedReminders(notes: Iterable<NoteMeta>, { settings, workspace, today, tasks, routine = false, events = false }: WantedOptions): Wanted[] {
  const all = [...notes].sort((a, b) => (a.path < b.path ? -1 : 1));
  const list: Wanted[] = [];
  const times = new Map<string, number>();
  const add = (about: string, title: string, date: string, from: string, at?: string): void => {
    const words = oneLine(title);
    if (!words) return;
    // Two things with the same name and day are two reminders.
    const time = (times.get(about) ?? 0) + 1;
    times.set(about, time);
    list.push({ key: `${workspace}.${createHash('sha256').update(`${about}\n${time}`).digest('hex').slice(0, 24)}`, title: words, date, from, ...(at !== undefined && { at }) });
  };
  for (const { kind, name, title, amount, date, remindOn } of upcomingReminders(readSubscriptions(all, settings), { today, days: DAYS_AHEAD, remindDays: settings.reminders.days })) {
    add([kind, name, date].join('\n'), [title, amount, sayDay(date)].filter(Boolean).join(', '), date, remindOn);
  }
  if (tasks) {
    const end = addDays(today, DAYS_AHEAD);
    for (const note of all) {
      if (inFolder(note.path, settings.folders.templates)) continue;
      for (const { done, due, text } of note.tasks) if (!done && due !== null && due >= today && due <= end) add(['task', text, due].join('\n'), plainText(text), due, due);
    }
  }
  if (events) {
    const known = readEvents(all, settings);
    for (let day = today; day <= addDays(today, DAYS_AHEAD); day = addDays(day, 1)) {
      for (const event of known) if (isOn(event, day)) add(['event', event.title, day].join('\n'), [event.title, event.place].filter(Boolean).join(', '), day, day, event.start === null ? undefined : clock(event.start));
    }
  }
  if (routine) {
    const routines = readRoutines(all, settings);
    const steps = routines.flatMap((one) => one.steps);
    const done = ticksByDay(all, routines, settings);
    for (let day = today; day < addDays(today, ROUTINE_DAYS); day = addDays(day, 1)) {
      for (const step of stepsOn(routines, day)) {
        const key = stepKey(step, steps);
        if (step.start !== null && !done.get(day)?.has(key)) add(['step', key, day].join('\n'), `${step.name}${step.amount ? ` (${step.amount})` : ''}`, day, day, clock(step.start));
      }
    }
  }
  return list.sort((a, b) => a.from.localeCompare(b.from) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title)).slice(0, MOST);
}

/** Local day and time to ring, such as "2026-03-04T09:00": the first chance from now on, and never after the day it is about. */
export function ringAt({ from, date, at }: Pick<Wanted, 'from' | 'date' | 'at'>, usual: string, now: Date): string {
  const time = at ?? usual;
  const today = toDay(now);
  const passed = time <= now.toTimeString().slice(0, 5);
  const next = from > today ? from : passed ? addDays(today, 1) : today;
  return `${next < date ? next : date}T${time}`;
}
