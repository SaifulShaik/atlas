import { addDays, fromDay } from './dates.ts';

/** 0 is Sunday, as in `Date`. */
export type Weekday = number;

/** Some days of the week, or once a week or a month counted from the first day. */
export type Repeat = Weekday[] | 'week' | 'month';

/** In the order of a British week. */
export const WEEK: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
export const EVERY_DAY = WEEK;
export const WORKDAYS: Weekday[] = [1, 2, 3, 4, 5];
export const WEEKEND: Weekday[] = [6, 0];
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const weekdayOf = (day: string): Weekday => fromDay(day).getDay();
export const inWeekOrder = (days: Iterable<Weekday>): Weekday[] => {
  const set = new Set(days);
  return WEEK.filter((day) => set.has(day));
};
const same = (a: Weekday[], b: Weekday[]): boolean => a.length === b.length && a.every((day) => b.includes(day));

const DAY = String.raw`(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:days?)?\b\.?`;
/** "Mon, Wed and Fri", "Monday to Friday". */
export const DAY_LIST = String.raw`${DAY}(?:\s*(?:,\s*and\b|,|and\b|&|\+|to\b|-|–)\s*${DAY})*`;
const ONLY_DAYS = new RegExp(`^${DAY_LIST}$`, 'i');

/** Days of the week as people write them. Null when it is something else. */
export function readDays(text: string): Weekday[] | null {
  const words = text.trim().toLowerCase().replace(/^on\s+/, '').replace(/\.$/, '');
  if (/^(?:daily|every ?day)$/.test(words)) return EVERY_DAY;
  if (/^(?:every )?(?:weekdays?|work(?:ing )?days?)$/.test(words)) return WORKDAYS;
  if (/^(?:every )?weekends?$/.test(words)) return WEEKEND;
  const list = words.replace(/^every\s+/, '');
  if (!ONLY_DAYS.test(list)) return null;
  const days = new Set<Weekday>();
  let last: Weekday | null = null;
  let through = false;
  for (const [part] of list.matchAll(/[a-z]+|-|–/g)) {
    if (/^(?:to|-|–)$/.test(part)) through = true;
    const day = DAY_NAMES.findIndex((name) => part.startsWith(name.toLowerCase()));
    if (day < 0) continue;
    // "Fri to Mon" goes over the weekend.
    if (through && last !== null) for (let next: Weekday = last; next !== day; next = (next + 1) % 7) days.add(next);
    days.add(day);
    last = day;
    through = false;
  }
  return inWeekOrder(days);
}

/** "every day", "weekdays", "weekends" or "Mon, Wed". */
export function daysText(days: Weekday[]): string {
  if (same(days, EVERY_DAY)) return 'every day';
  if (same(days, WORKDAYS)) return 'weekdays';
  if (same(days, WEEKEND)) return 'weekends';
  return inWeekOrder(days).map((day) => DAY_NAMES[day]).join(', ');
}

export function readRepeat(text: string): Repeat | null {
  const words = text.trim().toLowerCase();
  if (/^(?:weekly|(?:every |once a )?week)$/.test(words)) return 'week';
  if (/^(?:monthly|(?:every |once a )?month)$/.test(words)) return 'month';
  return readDays(words);
}

/** How it is written in a note, so that `readRepeat` reads the same. */
export const repeatText = (repeat: Repeat): string => (repeat === 'week' ? 'weekly' : repeat === 'month' ? 'monthly' : same(repeat, EVERY_DAY) ? 'daily' : daysText(repeat));

/** Whether something that began on `first` comes again on `day`. The 31st becomes the last day of a shorter month. */
export function comesOn(repeat: Repeat, first: string, day: string): boolean {
  if (day < first) return false;
  if (Array.isArray(repeat)) return repeat.includes(weekdayOf(day));
  if (repeat === 'week') return weekdayOf(day) === weekdayOf(first);
  const [wish, own] = [Number(first.slice(-2)), Number(day.slice(-2))];
  return own === wish || (own < wish && Number(addDays(day, 1).slice(-2)) === 1);
}

/** The same days of the week, all moved by so many days. */
export const shiftDays = (days: Weekday[], by: number): Weekday[] => inWeekOrder(days.map((day) => (((day + by) % 7) + 7) % 7));
