import type { NoteMeta, NotePath, Settings, Task } from '../types.ts';
import { daysBetween, toDay } from '../dates.ts';
import type { Backlink, Graph } from '../links.ts';
import { inFolder, stripMd, titleOf, topFolder } from '../paths.ts';
import { textOf } from '../records.ts';
import { makeNames } from './names.ts';

/** Something that could be tidier. `key` stays the same, so "leave it" can be remembered. */
export type LooseEnd = { key: string } & (
  | { kind: 'late'; task: Task }
  /** A link without a note. `fix` is the note it probably means. */
  | { kind: 'link'; target: string; from: Backlink[]; fix: NotePath | null }
  | { kind: 'same'; notes: [NotePath, NotePath] }
  /** One note at the top level, or a folder that belongs to no area. */
  | { kind: 'place'; path: string; count: number }
  | { kind: 'alone'; path: NotePath }
  | { kind: 'blank'; path: NotePath }
  | { kind: 'props'; path: NotePath; problem: string }
);

export type LooseKind = LooseEnd['kind'];

/** Most useful first: promises, then broken things, then order. */
export const LOOSE_KINDS: LooseKind[] = ['late', 'link', 'same', 'place', 'blank', 'props', 'alone'];

/** Notes without links are only a suggestion. If they counted, sorting the inbox would make this number grow. */
export const countLoose = (ends: LooseEnd[]): number => ends.filter(({ kind }) => kind !== 'alone').length;

const LONG_LATE = 7;
/** A new note gets a week to find its links. */
const SETTLED = 7;

/** Subscriptions and defects are found in their own views, so they need no links. */
const hasPlace = ({ props }: NoteMeta): boolean => ['subscription', 'defect', 'event', 'routine'].includes(textOf(props, 'type')?.toLowerCase() ?? '');

export function looseEnds(notes: Iterable<NoteMeta>, graph: Graph, { folders }: Settings, today: string): LooseEnd[] {
  const ends: LooseEnd[] = [];
  const isIn = (path: string, ...names: string[]): boolean => names.some((name) => inFolder(path, name));
  // Templates hold examples, and the inbox has its own desk.
  const real = [...notes].filter((note) => !isIn(note.path, folders.templates));
  const sorted = real.filter((note) => !isIn(note.path, folders.inbox));
  const kept = sorted.filter((note) => !isIn(note.path, folders.daily, folders.files));

  for (const note of real) {
    for (const task of note.tasks) {
      if (!task.done && task.due && daysBetween(task.due, today) > LONG_LATE) ends.push({ kind: 'late', key: `late:${task.path}:${task.text}`, task });
    }
  }

  const names = makeNames(kept);
  const known = new Set(sorted.map((note) => note.path));
  const broken = Map.groupBy(graph.broken.filter(({ from }) => known.has(from)), ({ target }) => stripMd(target).toLowerCase());
  for (const [key, from] of broken) ends.push({ kind: 'link', key: `link:${key}`, target: stripMd(from[0]!.target), from, fix: names.guess(from[0]!.target) });

  for (const pair of names.twins()) ends.push({ kind: 'same', key: `same:${pair.join('|')}`, notes: pair });

  const linked = (note: NoteMeta): boolean => !!graph.out.get(note.path)?.length || (graph.back.get(note.path) ?? []).some(({ from }) => !isIn(from, folders.templates));
  const homeless = new Map<string, number>();
  for (const { path, area } of kept) if (area === null && (topFolder(path) || (graph.out.get(path)?.length ?? 0) < 3)) homeless.set(topFolder(path) || path, (homeless.get(topFolder(path) || path) ?? 0) + 1);
  for (const [path, count] of homeless) ends.push({ kind: 'place', key: `place:${path}`, path, count });

  for (const note of kept) {
    if (note.blank) ends.push({ kind: 'blank', key: `blank:${note.path}`, path: note.path });
    else if (note.area !== null && !linked(note) && !hasPlace(note) && daysBetween(toDay(new Date(note.created)), today) >= SETTLED) ends.push({ kind: 'alone', key: `alone:${note.path}`, path: note.path });
    if (note.propsError) ends.push({ kind: 'props', key: `props:${note.path}`, path: note.path, problem: note.propsError });
  }
  return ends;
}

/** A plain name for one loose end, for messages. */
export const looseName = (end: LooseEnd): string => (end.kind === 'late' ? end.task.text : end.kind === 'link' ? end.target : end.kind === 'same' ? titleOf(end.notes[1]) : titleOf(end.path));
