import { fromDay } from './dates.ts';

/** Times of day are whole minutes since midnight, as a clock on the wall shows them. */
export const DAY_MINUTES = 1440;

const HALF = String.raw`(?:\s*([ap])\.?m\b\.?)`;
/** "06:10", "6 am", "6.30 pm". A bare number is no time, and "1.50" is more likely an amount. */
export const TIME = String.raw`(?:([01]?\d|2[0-4]):([0-5]\d)${HALF}?|(1[0-2]|0?\d)(?:\.([0-5]\d))?${HALF})`;
const ONE_TIME = new RegExp(`^${TIME}$`, 'i');

/** Minutes from the groups that `TIME` finds. */
export function timeFrom(groups: (string | undefined)[]): number | null {
  const [h24, m24, half24, h12, m12, half12] = groups;
  const half = (half24 ?? half12)?.toLowerCase();
  let hour = Number(h24 ?? h12);
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === 'p' ? 12 : 0);
  }
  const minutes = hour * 60 + Number(m24 ?? m12 ?? 0);
  return minutes <= DAY_MINUTES ? minutes % DAY_MINUTES : null;
}

export function readTime(text: string): number | null {
  const found = ONE_TIME.exec(text.trim());
  return found && timeFrom(found.slice(1));
}

/** "06:10". Also for a time after the next midnight. */
export function clock(minutes: number): string {
  const time = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`;
}

/** "15 min", "1 h", "1 h 30 min". Null when it is not only a length. */
export function readLength(text: string): number | null {
  const found = /^(?:(\d{1,2})\s*(?:h|hrs?|hours?)\b\.?)?\s*(?:(\d{1,3})\s*(?:m|mins?|minutes?)\b\.?)?$/i.exec(text.trim());
  const minutes = Number(found?.[1] ?? 0) * 60 + Number(found?.[2] ?? 0);
  return minutes > 0 && minutes < DAY_MINUTES ? minutes : null;
}

export const lengthText = (minutes: number): string => [minutes >= 60 && `${Math.floor(minutes / 60)} h`, minutes % 60 > 0 && `${minutes % 60} min`].filter(Boolean).join(' ');

/** How long it is from one time to the next time the clock shows the other. */
export const lengthTo = (start: number, end: number): number => (end - start + DAY_MINUTES) % DAY_MINUTES;

/** The moment a clock shows this time. An hour that is skipped in spring moves on by one. */
export function momentOf(day: string, minutes: number): Date {
  const date = fromDay(day);
  date.setHours(0, minutes, 0, 0);
  return date;
}

export const minutesOf = (moment: Date): number => moment.getHours() * 60 + moment.getMinutes();
