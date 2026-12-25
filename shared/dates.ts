/** Days are written YYYY-MM-DD and always mean the local calendar day. */

const pad = (n: number): string => String(n).padStart(2, '0');

export const toDay = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function fromDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  return toDay(fromDay(text)) === text;
}

export function addDays(day: string, count: number): string {
  const date = fromDay(day);
  date.setDate(date.getDate() + count);
  return toDay(date);
}

/** Whole days from one day to another. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const [a, b] = [from, to].map((day) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y!, m! - 1, d!);
  });
  return Math.round((b! - a!) / 86_400_000);
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Reads a day the way people type it: "today", "tomorrow", "friday", "next week",
 * "in 3 days", "2026-01-31". Returns null when it is not a day.
 */
export function parseDay(text: string, today: string): string | null {
  const input = text.trim().toLowerCase();
  if (isDay(input)) return input;
  if (input === 'today') return today;
  if (input === 'tomorrow') return addDays(today, 1);
  if (input === 'next week') return addDays(today, 7);
  const inDays = input.match(/^in (\d{1,3}) (day|week)s?$/);
  if (inDays) return addDays(today, Number(inDays[1]) * (inDays[2] === 'week' ? 7 : 1));
  const weekday = WEEKDAYS.findIndex((name) => name === input || name.slice(0, 3) === input);
  if (weekday >= 0) {
    const ahead = (weekday - fromDay(today).getDay() + 7) % 7 || 7;
    return addDays(today, ahead);
  }
  return null;
}
