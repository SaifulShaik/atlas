import { addDays, daysBetween, fromDay, isDay, toDay } from './dates.ts';

/** How often something is paid. */
export type Every = 'week' | 'month' | 'quarter' | 'year';

export const EVERY: Every[] = ['week', 'month', 'quarter', 'year'];

const MONTHS: Record<Exclude<Every, 'week'>, number> = { month: 1, quarter: 3, year: 12 };

/** Reads "monthly", "a year", "every 3 months" and the like. */
export function readEvery(text: string): Every | null {
  const word = text.trim().toLowerCase().replace(/^(?:(?:every|each|per|an?|1)\s+|\/\s*)/, '');
  if (/^(?:weeks?|weekly|wk)$/.test(word)) return 'week';
  if (/^(?:months?|monthly|mo)$/.test(word)) return 'month';
  if (/^(?:quarters?|quarterly|3 months|three months)$/.test(word)) return 'quarter';
  if (/^(?:years?|yearly|annual|annually|yr|12 months)$/.test(word)) return 'year';
  return null;
}

/** The day of the month in that many months. `wish` is the day it should be: the 31st becomes the last day where there is none. */
function inMonths(day: string, count: number, wish: number): string {
  const from = fromDay(day);
  const last = new Date(from.getFullYear(), from.getMonth() + count + 1, 0);
  return toDay(new Date(last.getFullYear(), last.getMonth(), Math.min(wish, last.getDate())));
}

/**
 * The day after `count` steps. Always counted from the first day, so that 31 January, 28 February and 31 March
 * follow each other. `wish` is the real day of the month when `day` itself is already a shortened one.
 */
export function afterCycles(day: string, every: Every, count: number, wish: number | null = null): string {
  if (every === 'week') return addDays(day, 7 * count);
  return inMonths(day, MONTHS[every] * count, wishFor(day, wish));
}

/** The day of the month to aim for. A `wish` that does not fit the day was forgotten there, so it does not count. */
export function wishFor(day: string, wish: number | null): number {
  const own = fromDay(day).getDate();
  const isLast = fromDay(addDays(day, 1)).getDate() === 1;
  return wish !== null && isLast && wish > own && wish <= 31 ? wish : own;
}

/** How many steps it takes until the day is not before `today`. */
export function cyclesUntil(day: string, every: Every, today: string, wish: number | null = null): number {
  if (!isDay(day) || day >= today) return 0;
  let count = every === 'week' ? Math.floor(daysBetween(day, today) / 7) : Math.max(0, Math.floor(monthsBetween(day, today) / MONTHS[every]) - 1);
  while (afterCycles(day, every, count, wish) < today) count++;
  return count;
}

const monthsBetween = (from: string, to: string): number => {
  const [a, b] = [fromDay(from), fromDay(to)];
  return (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
};
