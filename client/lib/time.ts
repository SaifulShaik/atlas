import { addDays, daysBetween, fromDay, toDay } from '../../shared/dates.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const full = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const longDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** "just now", "12 min ago", "3 h ago", "yesterday", "4 days ago", "12 Jan". */
export function timeAgo(time: number, now = Date.now()): string {
  const past = Math.max(0, now - time);
  if (past < MINUTE) return 'just now';
  if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`;
  const days = daysBetween(toDay(new Date(time)), toDay(new Date(now)));
  if (days === 0) return `${Math.floor(past / HOUR)} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return shortDate(time, now);
}

export function shortDate(time: number, now = Date.now()): string {
  const date = new Date(time);
  return (date.getFullYear() === new Date(now).getFullYear() ? dayMonth : dayMonthYear).format(date);
}

/** "4 Mar" for a day such as 2026-03-04, also for one that has passed. */
export const shortDay = (day: string): string => shortDate(fromDay(day).getTime());

export const fullDate = (time: number): string => full.format(time);

/** "Friday 25 December" */
export const longDate = (day: string): string => longDay.format(fromDay(day));

export const today = (): string => toDay(new Date());

/** How people say a due date: "today", "tomorrow", "Friday", "2 days late", "14 Jan". */
export function dueLabel(due: string, now = today()): string {
  const days = daysBetween(now, due);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return '1 day late';
  if (days < 0) return days > -60 ? `${-days} days late` : `due ${shortDate(fromDay(due).getTime())}`;
  if (days < 7) return weekday.format(fromDay(due));
  return shortDate(fromDay(due).getTime());
}

/** The Monday of the week that holds this day. */
export const weekStart = (day: string): string => addDays(day, -((fromDay(day).getDay() + 6) % 7));
