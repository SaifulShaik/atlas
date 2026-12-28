import { randomBytes } from 'node:crypto';
import type { NotePath, WorkspaceKind } from '../../shared/types.ts';
import { toDay } from '../../shared/dates.ts';
import { minutesOf } from '../../shared/times.ts';
import { nextDays, sayTime } from '../../shared/talk/words.ts';

const WHO: Record<WorkspaceKind, string> = { business: 'the founder of a small company', personal: 'one person, about everyday life' };

export const talkRules = (template: string, kind: WorkspaceKind): string => template.trim().replaceAll('{{who}}', WHO[kind]);

export interface Exchange {
  said: string;
  answer: string;
}

export interface TurnParts {
  said: string;
  now: Date;
  /** All that Atlas knows, for the first turn of a process and of a day. */
  world: string | null;
  /** What is different since the last turn. */
  changes?: string | null;
  notes: { path: NotePath; text: string }[];
  /** What the app did with the last answer, in its own words. */
  done: string;
  /** Said before a new process began. Empty when this one heard all of it. */
  before: Exchange[];
}

/** One turn. The words of the person stand last and alone, so nothing else can pass for them. */
export function turnPrompt({ said, now, world, changes, notes, done, before }: TurnParts): string {
  // Nobody can write the end of a block into a note, because nobody knows this number before.
  const mark = randomBytes(8).toString('hex');
  const block = (text: string): string => `<material mark="${mark}">\n${text}\n</material mark="${mark}">`;
  const today = toDay(now);
  const parts = [`It is ${nextDays(today, 1)[0]!}, ${sayTime(minutesOf(now))}.`];
  if (world !== null) parts.push(`The next days: ${nextDays(today, 8).slice(1).join(', ')}.`, `What is in the app now:\n\n${block(world)}`);
  if (changes) parts.push(`What changed in the app since then:\n\n${block(changes)}`);
  if (notes.length) parts.push(`Notes that may fit:\n\n${notes.map(({ path, text }) => block(`File: ${path}\n\n${text}`)).join('\n\n')}`);
  if (before.length) parts.push(`Earlier in this conversation:\n\n${block(before.map(({ said: words, answer }) => `They said: ${words}\nYou said: ${answer || '(nothing)'}`).join('\n\n'))}`);
  if (done) parts.push(`What the app did after your last answer:\n\n${block(done)}`);
  parts.push(`They say:\n\n${said}`);
  return parts.join('\n\n');
}
