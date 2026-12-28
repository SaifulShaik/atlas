import { daysText } from '../../../shared/repeats.ts';
import type { StepText } from '../../../shared/routines.ts';
import type { Thing } from '../../../shared/schedule.ts';
import type { StepRecord } from '../../../shared/ticks.ts';
import { clock } from '../../../shared/times.ts';
import { longDate, shortDay } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';

/** "10:00 to 11:00", "10:00", or null for the whole day. */
export const timeText = ({ start, end }: { start: number | null; end: number | null }): string | null => (start === null ? null : `${clock(start)}${end === null ? '' : ` to ${clock(end)}`}`);

const PAYS = { payment: 'Payment', trial: 'Trial ends', cancel: 'Last day to cancel' };

/** What it is, in a word. */
export function kindText(thing: Thing): string {
  switch (thing.kind) {
    case 'event':
      return thing.event.meeting ? 'Meeting' : 'Event';
    case 'step':
      return { step: 'Routine', rule: 'Rule', take: 'To take' }[thing.step.kind];
    case 'task':
      return 'Task';
    case 'payment':
      return PAYS[thing.reminder.kind];
  }
}

/** The small print: an amount, a place, people. */
export function detailOf(thing: Thing): string | null {
  switch (thing.kind) {
    case 'event':
      return [thing.event.place, thing.event.people.join(', ')].filter(Boolean).join(' · ') || null;
    case 'step':
      return thing.step.amount;
    case 'payment':
      return thing.reminder.amount;
    default:
      return null;
  }
}

/** Everything in one line, for screen readers. */
export const spoken = (thing: Thing): string => [`${kindText(thing)}: ${thing.title}`, timeText(thing), detailOf(thing), thing.kind === 'event' && thing.event.repeat && 'comes again'].filter(Boolean).join(', ');

/** "4 to 10 Mar" would hide the month, so both ends are written. */
export const rangeText = (from: string, to: string): string => (from === to ? longDate(from) : `${shortDay(from)} to ${shortDay(to)}`);

/** What a step says besides its name. */
export const stepDetail = ({ amount, days }: StepText): string => [amount, days.length < 7 && daysText(days)].filter(Boolean).join(' · ');

/** Says plainly how it went. No praise and no blame. */
export function recordText({ kept, due, run, missed }: StepRecord): string {
  if (!due) return 'Not done yet';
  return [`${kept} of ${plural(due, 'day')} in the last 4 weeks`, run > 0 && `${plural(run, 'day')} in a row`, missed && `last missed ${shortDay(missed)}`].filter(Boolean).join(' · ');
}
