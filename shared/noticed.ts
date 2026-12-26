import type { AreaId, NoteMeta, NotePath, Task, WorkspaceKind } from './types.ts';
import type { AreaFacts } from './company.ts';
import { daysBetween, toDay } from './dates.ts';
import { nextPayment, type Subscription } from './subscriptions.ts';

/**
 * What Atlas sees by itself. Every rule is one simple look at the notes, on this computer, that can be checked by
 * hand. One entry for each area and rule at most, so that it never turns into a second list of tasks.
 */
export type NoticedKind = 'late' | 'steps' | 'quiet' | 'owner' | 'passed';

export interface Noticed {
  /** Stays the same while the entry is about the same area and rule. */
  id: string;
  kind: NoticedKind;
  area: AreaId | null;
  /** What is wrong, as the title of a defect. */
  title: string;
  /** What Atlas saw, and when it looked. */
  why: string;
  nextStep: string;
  /** What to look at, with a key each. A key that was dismissed once does not come back. */
  things: { key: string; path: NotePath | null; line?: number; text: string }[];
}

/** What somebody dismissed. */
export type Left = ReadonlySet<string>;

const LONG_LATE = 14;

const many = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;

function lateTasks({ area, late }: AreaFacts, today: string, left: Left): Noticed | null {
  const keyOf = ({ path, text }: Task): string => `noticed:late:${path}:${text}`;
  const old = late.filter((task) => daysBetween(task.due!, today) > LONG_LATE && !left.has(keyOf(task)));
  if (!old.length) return null;
  const one = old.length === 1;
  return {
    id: `late:${area.id}`,
    kind: 'late',
    area: area.id,
    title: one ? `A task in ${area.name} is stuck` : `Tasks in ${area.name} are stuck`,
    why: `${many(old.length, 'task')} ${one ? 'has' : 'have'} been late for more than two weeks.`,
    nextStep: one ? 'Do it, give it a new day, or let it go.' : 'Do them, give them a new day, or let them go.',
    things: old.map((task) => ({ key: keyOf(task), path: task.path, line: task.line, text: task.text })),
  };
}

const QUIET = 30;

const daysSince = (time: number, today: string): number => daysBetween(toDay(new Date(time)), today);

/** Nothing new or changed for a month. An area that never had a note counts once the other notes are that old. */
function quietArea({ area, notes }: AreaFacts, today: string, oldest: number, left: Left): Noticed | null {
  const last = Math.max(...notes.map(({ modified }) => modified));
  if (daysSince(notes.length ? last : oldest, today) < QUIET) return null;
  const key = `noticed:quiet:${area.id}:${notes.length ? toDay(new Date(last)) : 'never'}`;
  if (left.has(key)) return null;
  return {
    id: `quiet:${area.id}`,
    kind: 'quiet',
    area: area.id,
    title: `Nobody looks after ${area.name}`,
    why: notes.length ? `No note was written or changed there for ${daysSince(last, today)} days.` : 'It has no notes at all.',
    nextStep: `Write down how ${area.name} is doing, or take the area out in the settings.`,
    things: [{ key, path: notes[0]?.path ?? null, text: notes[0]?.title ?? area.name }],
  };
}

/** The plan of an area has open steps, and nobody has touched it for a month. */
function oldSteps({ area, home, steps }: AreaFacts, today: string, left: Left): Noticed | null {
  const open = steps.filter(({ done }) => !done);
  if (!home || !open.length || daysSince(home.modified, today) < QUIET) return null;
  const key = `noticed:steps:${area.id}:${toDay(new Date(home.modified))}`;
  if (left.has(key)) return null;
  return {
    id: `steps:${area.id}`,
    kind: 'steps',
    area: area.id,
    title: `The set-up of ${area.name} stands still`,
    why: `${steps.length - open.length} of ${many(steps.length, 'step')} done, and nothing changed there for ${daysSince(home.modified, today)} days.`,
    nextStep: open[0]!.text,
    things: [{ key, path: home.path, line: open[0]!.line, text: open[0]!.text }],
  };
}

/** A day in the note that is this old was not only forgotten for a moment. */
const PASSED = 31;

function noOwner(subs: Subscription[], area: AreaId | null, left: Left): Noticed | null {
  const keyOf = ({ path }: Subscription): string => `noticed:owner:${path}`;
  const own = subs.filter((sub) => sub.area === area && sub.owner === null && sub.status !== 'cancelled' && !left.has(keyOf(sub)));
  if (!own.length) return null;
  const one = own.length === 1;
  return {
    id: `owner:${area}`,
    kind: 'owner',
    area,
    title: one ? `Nobody owns "${own[0]!.title}"` : `Nobody owns ${own.length} subscriptions`,
    why: `${one ? 'This subscription has' : 'These subscriptions have'} no owner, so nobody decides whether to keep ${one ? 'it' : 'them'}.`,
    nextStep: 'Write down who decides about each one.',
    things: own.map((sub) => ({ key: keyOf(sub), path: sub.path, text: sub.title })),
  };
}

function passedDay(subs: Subscription[], area: AreaId | null, today: string, left: Left): Noticed | null {
  const keyOf = ({ path, next }: Subscription): string => `noticed:passed:${path}:${next}`;
  const long = (sub: Subscription): boolean => sub.next !== null && sub.next < today && (sub.status === 'trial' || daysBetween(sub.next, today) > PASSED || nextPayment(sub, today) === null);
  const own = subs.filter((sub) => sub.area === area && sub.status !== 'cancelled' && long(sub) && !left.has(keyOf(sub)));
  if (!own.length) return null;
  return {
    id: `passed:${area}`,
    kind: 'passed',
    area,
    title: own.length === 1 ? `Nobody checked "${own[0]!.title}"` : `Nobody checked ${own.length} subscriptions`,
    why: `${own.length === 1 ? 'Its day' : 'Their days'} in the notes passed long ago, or a trial has ended.`,
    nextStep: 'Look whether they were paid, and mark them as paid or cancelled.',
    things: own.map((sub) => ({ key: keyOf(sub), path: sub.path, text: sub.title })),
  };
}

interface Look {
  /** From `areaFacts()`. */
  facts: AreaFacts[];
  /** From `realNotes()`. */
  notes: NoteMeta[];
  subs: Subscription[];
  today: string;
  kind: WorkspaceKind;
  left: Left;
}

/** The most urgent first. An area without any life says only that, and only while there is life elsewhere: a holiday is no defect. */
export function whatAtlasNoticed({ facts, notes, subs, today, kind, left }: Look): Noticed[] {
  const oldest = Math.min(...notes.map(({ created }) => created));
  const alive = notes.some(({ modified }) => daysSince(modified, today) < QUIET);
  const areas = [...new Set(subs.map(({ area }) => area))];
  const list = [
    ...facts.map((one) => lateTasks(one, today, left)),
    ...areas.map((area) => passedDay(subs, area, today, left)),
    // Alone at home, everything is yours anyway.
    ...(kind === 'business' ? areas.map((area) => noOwner(subs, area, left)) : []),
    ...(alive ? facts.map((one) => quietArea(one, today, oldest, left) ?? oldSteps(one, today, left)) : []),
  ];
  return list.filter((one) => one !== null);
}
