import { addDays, daysBetween } from '../../../shared/dates.ts';
import { inFolder, titleOf } from '../../../shared/paths.ts';
import { taskLine } from '../../../shared/tidy.ts';
import type { NotePath } from '../../../shared/types.ts';
import { weekStart } from '../../lib/time.ts';

const NAME = 'Weekly review';
export const reviewTitle = (day: string): string => `${day} ${NAME}`;

/** True when a weekly review was written in the last few days. */
export function hasReview(paths: Iterable<NotePath>, daily: string, now: string): boolean {
  for (const path of paths) {
    const [day = '', ...rest] = titleOf(path).split(' ');
    if (rest.join(' ') === NAME && inFolder(path, daily) && Math.abs(daysBetween(day, now)) < 5) return true;
  }
  return false;
}

/** Monday of the week the review plans for: the coming one from Friday on, otherwise this one. */
export function plannedWeek(now: string): string {
  const monday = weekStart(now);
  return daysBetween(monday, now) >= 4 ? addDays(monday, 7) : monday;
}

export interface ReviewFacts {
  done: string[];
  wishes: string[];
  thoughts: string;
}

/** The note the review ends in. The three things are tasks, so they come up on Today. */
export function reviewNote({ done, wishes, thoughts }: ReviewFacts, now: string): string {
  const monday = plannedWeek(now);
  const from = monday < now ? now : monday;
  return [
    ...(wishes.length ? ['## Three things that matter next', '', ...wishes.map((text) => taskLine({ text, due: from, high: true })), ''] : []),
    ...(thoughts.trim() ? ['## Thoughts', '', thoughts.trim(), ''] : []),
    ...(done.length ? ['## Done this week', '', ...done.map((text) => `- ${text}`), ''] : []),
  ].join('\n');
}
