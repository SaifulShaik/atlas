import type { Area, NoteMeta, Run, Settings, Task } from './types.ts';
import { areaOfPath } from './areas.ts';
import { addDays, fromDay, toDay } from './dates.ts';
import type { Graph } from './links.ts';
import { inFolder, safeTitle } from './paths.ts';

/** The facts behind the company view. Each one is worked out from the notes, so it can be traced back to a file. */

const startOf = (day: string): number => fromDay(day).getTime();
const compare = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

/** Templates hold example tasks and links that should not count as real ones. Newest change first. */
export const realNotes = (notes: Iterable<NoteMeta>, { folders }: Settings): NoteMeta[] =>
  [...notes].filter((note) => !inFolder(note.path, folders.templates)).sort((a, b) => b.modified - a.modified || compare(a.path, b.path));

/* ---------- Tasks ---------- */

/** Due by today, then due within a week, then marked as important, then with a later day, then the rest. */
function urgency({ due, high }: Task, today: string): number {
  if (due !== null && due <= today) return 0;
  if (due !== null && due <= addDays(today, 7)) return 1;
  if (high) return 2;
  return due !== null ? 3 : 4;
}

export const mostUrgentFirst =
  (today: string) =>
  (a: Task, b: Task): number =>
    urgency(a, today) - urgency(b, today) || compare(a.due ?? '~', b.due ?? '~') || Number(b.high) - Number(a.high) || compare(a.path, b.path) || a.line - b.line;

const isLate = (task: Task, today: string): boolean => task.due !== null && task.due < today;

/** Open tasks that need the founder now, wherever they are written. */
export function dueNow(notes: NoteMeta[], today: string): { late: Task[]; today: Task[] } {
  const due = notes.flatMap((note) => note.tasks.filter((task) => !task.done && task.due !== null && task.due <= today)).sort(mostUrgentFirst(today));
  return { late: due.filter((task) => isLate(task, today)), today: due.filter((task) => task.due === today) };
}

/* ---------- Areas ---------- */

export interface AreaFacts {
  area: Area;
  /** The note with the area's own name in its folder, such as "Sales/Sales.md". Its tasks are the set-up steps. */
  home: NoteMeta | null;
  /** Newest change first. The home note counts too. */
  notes: NoteMeta[];
  /** How many of them were written or changed in the last seven days. */
  changed: number;
  /** In the order of the file, ticked ones included. */
  steps: Task[];
  /** Open tasks of all other notes, the most urgent first. */
  tasks: Task[];
  /** Every open task past its day, steps included. */
  late: Task[];
  /** The most connected notes besides the home note, which links to everything anyway. */
  hubs: { note: NoteMeta; links: number }[];
}

function homeOf({ name, folder }: Area, notes: NoteMeta[]): NoteMeta | null {
  const named = (title: string): NoteMeta | undefined => notes.find((note) => note.path.toLowerCase() === `${folder}/${title}.md`.toLowerCase());
  return named(safeTitle(name)) ?? named(folder) ?? null;
}

/** Works out all areas at once, in the founder's order. `notes` comes from `realNotes()`. */
export function areaFacts(notes: NoteMeta[], graph: Graph, areas: Area[], today: string): AreaFacts[] {
  const since = startOf(addDays(today, -6));
  const inside = new Map<string, NoteMeta[]>(areas.map(({ id }) => [id, []]));
  for (const note of notes) if (note.area) inside.get(note.area)?.push(note);
  return areas.map((area) => {
    const own = inside.get(area.id)!;
    const home = homeOf(area, own);
    const open = own.flatMap((note) => note.tasks.filter((task) => !task.done)).sort(mostUrgentFirst(today));
    return {
      area,
      home,
      notes: own,
      changed: own.filter((note) => note.modified >= since).length,
      steps: home?.tasks ?? [],
      tasks: open.filter((task) => task.path !== home?.path),
      late: open.filter((task) => isLate(task, today)),
      hubs: own
        .filter((note) => note !== home && graph.degree(note.path) > 1)
        .map((note) => ({ note, links: graph.degree(note.path) }))
        .sort((a, b) => b.links - a.links)
        .slice(0, 3),
    };
  });
}

/** What to do next: what is late, then the next set-up steps, then the other tasks. */
export function nextUp({ late, steps, tasks }: AreaFacts, limit = 3): Task[] {
  return [...new Set([...late, ...steps.filter((step) => !step.done), ...tasks])].slice(0, limit);
}

/** From the front of the brain to the back, which is also from top to bottom when you look from behind. */
const LEVELS = ['frontal', 'parietal', 'temporal', 'occipital'];

/** Puts each area on the side of its lobe. */
export function sidesOf<T extends { area: Area }>(facts: T[]): { left: T[]; right: T[] } {
  const level = ({ area }: T): number => LEVELS.indexOf(area.region.split('-')[0]!);
  const side = (name: string): T[] => facts.filter(({ area }) => area.region.endsWith(name)).sort((a, b) => level(a) - level(b));
  return { left: side('left'), right: side('right') };
}

/** The area a draft belongs to: where it would be saved, or else the note it works on. */
export const areaOfRun = ({ draft, notePath }: Run, areas: Area[]): string | null => areaOfPath(draft?.path ?? '', areas) ?? areaOfPath(notePath ?? '', areas);

/* ---------- The week ---------- */

export interface WeekFacts {
  /** Notes written in the last seven days, and the links they brought. */
  written: number;
  links: number;
  /** Older notes that changed. Only the last change of a note is known, so there is no number for earlier weeks. */
  changed: number;
  done: number;
  /** Seven days, today last. Together they add up to the numbers above. */
  days: { day: string; notes: number; tasks: number }[];
  /** The seven days before that, or null while the notes do not go back that far. */
  before: { written: number; done: number } | null;
}

export function weekFacts(notes: NoteMeta[], graph: Graph, today: string): WeekFacts {
  const first = addDays(today, -6);
  const [end, since, earlier] = [startOf(addDays(today, 1)), startOf(first), startOf(addDays(first, -7))];
  const days = Array.from({ length: 7 }, (_, i) => ({ day: addDays(first, i), notes: 0, tasks: 0 }));
  const facts: WeekFacts = { written: 0, links: 0, changed: 0, done: 0, days, before: null };
  const before = { written: 0, done: 0 };
  let oldest = Infinity;
  for (const note of notes) {
    oldest = Math.min(oldest, note.created);
    if (note.modified >= since && note.modified < end) {
      days.find(({ day }) => day === toDay(new Date(note.modified)))!.notes++;
      if (note.created >= since) {
        facts.written++;
        facts.links += graph.out.get(note.path)?.length ?? 0;
      } else facts.changed++;
    }
    if (note.created >= earlier && note.created < since) before.written++;
    for (const { done, doneOn } of note.tasks) {
      if (!done || doneOn === null || doneOn > today) continue;
      if (doneOn >= first) {
        facts.done++;
        days.find(({ day }) => day === doneOn)!.tasks++;
      } else if (doneOn >= addDays(first, -7)) before.done++;
    }
  }
  if (oldest < earlier) facts.before = before;
  return facts;
}

/* ---------- What happened ---------- */

export type LogEvent =
  | { kind: 'new' | 'changed'; day: string; at: number; note: NoteMeta }
  /** Notes that came or changed together, such as a copied folder. */
  | { kind: 'many'; day: string; at: number; what: 'new' | 'changed'; notes: NoteMeta[] }
  /** Only the day is written next to a finished task. */
  | { kind: 'done'; day: string; at: null; task: Task }
  | { kind: 'run'; day: string; at: number; run: Run };

type NoteEvent = Extract<LogEvent, { note: NoteMeta }>;

const TOGETHER = 60_000;
const MANY = 4;

/** Newest first. Finished tasks come first in their day, because their time is not known. */
export function whatHappened(notes: NoteMeta[], runs: Run[], today: string, limit = 60): { day: string; events: LogEvent[] }[] {
  const timed: Exclude<LogEvent, { kind: 'done' }>[] = [];
  let group: NoteEvent[] = [];
  const close = (): void => {
    if (group.length < MANY) timed.push(...group);
    else timed.push({ kind: 'many', day: group[0]!.day, at: group[0]!.at, what: group[0]!.kind, notes: group.map(({ note }) => note) });
    group = [];
  };
  const events = notes.flatMap((note): NoteEvent[] => {
    const [wrote, changed] = [toDay(new Date(note.created)), toDay(new Date(note.modified))];
    const last: NoteEvent = { kind: wrote === changed ? 'new' : 'changed', day: changed, at: note.modified, note };
    return wrote === changed ? [last] : [last, { kind: 'new', day: wrote, at: note.created, note }];
  });
  for (const event of events.sort((a, b) => b.at - a.at)) {
    const last = group.at(-1);
    if (last && (last.kind !== event.kind || last.day !== event.day || last.at - event.at > TOGETHER)) close();
    if (timed.length >= limit) break;
    group.push(event);
  }
  close();
  for (const run of runs) {
    const at = run.decidedAt ?? run.finishedAt ?? run.startedAt ?? run.createdAt;
    timed.push({ kind: 'run', day: toDay(new Date(at)), at, run });
  }

  const days = new Map<string, LogEvent[]>();
  const add = (event: LogEvent): void => {
    const list = days.get(event.day);
    if (list) list.push(event);
    else days.set(event.day, [event]);
  };
  for (const note of notes) for (const task of note.tasks) if (task.done && task.doneOn !== null && task.doneOn <= today) add({ kind: 'done', day: task.doneOn, at: null, task });
  for (const event of timed.sort((a, b) => b.at - a.at)) add(event);

  let left = limit;
  const log: { day: string; events: LogEvent[] }[] = [];
  for (const day of [...days.keys()].sort().reverse()) {
    if (left <= 0) break;
    const list = days.get(day)!.slice(0, left);
    left -= list.length;
    log.push({ day, events: list });
  }
  return log;
}

/* ---------- What comes in ---------- */

/** Notes that wait to be sorted, the latest first. */
export function inboxFacts(notes: NoteMeta[], { folders }: Settings): { count: number; oldest: number | null; latest: NoteMeta[] } {
  const waiting = notes.filter((note) => inFolder(note.path, folders.inbox)).sort((a, b) => b.created - a.created || compare(a.path, b.path));
  return { count: waiting.length, oldest: waiting.at(-1)?.created ?? null, latest: waiting.slice(0, 3) };
}

/** The title of a quick thought: its first line, cut at a word. The whole text goes into the note. */
export function thoughtTitle(text: string, limit = 60): string {
  const title = safeTitle(text.trim().split('\n')[0]!, 'Thought');
  if (title.length <= limit) return title;
  const cut = title.lastIndexOf(' ', limit);
  return title.slice(0, cut > 20 ? cut : limit).trimEnd();
}

