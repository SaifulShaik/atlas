import type { AreaFacts, WeekFacts } from '../../../shared/company.ts';
import { daysBetween, toDay } from '../../../shared/dates.ts';
import { shortDate } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';

/** How long nothing has changed: "quiet for 9 days", "quiet for 3 weeks", "quiet since 3 Oct". */
export function quietFor(time: number, today: string): string {
  const days = daysBetween(toDay(new Date(time)), today);
  if (days < 14) return `quiet for ${plural(days, 'day')}`;
  if (days < 63) return `quiet for ${Math.floor(days / 7)} weeks`;
  return `quiet since ${shortDate(time)}`;
}

/** Nobody has worked here yet: no step is ticked and no note was changed after it came. */
export const isUntouched = ({ notes, steps }: AreaFacts): boolean =>
  !notes.length || (steps.length > 0 && !steps.some((step) => step.done) && notes.every((note) => note.modified - note.created < 60_000));

/** One line about how an area is doing. One that nobody has started says what it is for. */
export function stateOf(facts: AreaFacts, today: string): string {
  const { area, notes, changed, steps } = facts;
  if (isUntouched(facts)) return area.purpose || 'Nothing here yet.';
  const done = steps.filter((step) => step.done).length;
  const size = done < steps.length ? `${done} of ${steps.length} steps done` : plural(notes.length, 'note');
  return `${size}, ${changed ? `${changed} changed this week` : quietFor(notes[0]!.modified, today)}`;
}

/** The week in a sentence. Says nothing about what did not happen, unless nothing happened. */
export function weekText({ written, links, changed, done }: WeekFacts): string {
  const parts = [
    written && `${plural(written, 'new note')}${links ? ` with ${plural(links, 'link')}` : ''}`,
    changed && (written ? `${plural(changed, 'other')} changed` : `${plural(changed, 'note')} changed`),
    done && `${plural(done, 'task')} done`,
  ].filter((part) => typeof part === 'string');
  if (!parts.length) return 'Nothing changed in the last seven days.';
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]} in the last seven days.`;
}

export const beforeText = ({ before }: WeekFacts): string | null => before && `The seven days before: ${plural(before.written, 'new note')}, ${plural(before.done, 'task')} done.`;
