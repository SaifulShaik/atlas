import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { isDay, toDay } from '../../shared/dates.ts';
import type { Resolver } from '../../shared/links.ts';
import { dirname, freePath, join, safeTitle, stripMd, titleOf } from '../../shared/paths.ts';
import { addRelated, countLoose, insertTasks, linkName, looseEnds, makeTidyIndex, mergeInto, readThought, retarget, taskFromNote, taskLine, type LooseEnd, type NewTask, type TidyIndex } from '../../shared/tidy.ts';
import type { NoteMeta, NotePath } from '../../shared/types.ts';
import { takeBack } from '../../shared/undo.ts';
import { api, ApiFailure, messageOf } from '../lib/api.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { shortDate, today } from '../lib/time.ts';
import { plural } from '../lib/words.ts';
import { unsaved } from './actions.ts';
import { closeTab, followTabs } from './tabs.ts';
import { toast } from './ui.ts';
import { applyNotes, graphOf, lastOf, useVault } from './vault.ts';

/** What an action did, and how to take it back. */
export interface Done {
  message: string;
  /** The note to look at now, if there is one. */
  path?: NotePath;
  undo: Undo;
  /** It made new notes, so taking it back moves them to the trash. A phone may not do that. */
  made?: true;
}
export type Undo = () => Promise<unknown>;

/** Knows what the notes of each area are about. */
export const tidyIndexOf = lastOf(({ notes, settings }): TidyIndex => makeTidyIndex(notes.values(), graphOf(notes), settings));
const endsOf = lastOf(({ notes, settings }, day): LooseEnd[] => looseEnds(notes.values(), graphOf(notes), settings, day));

const useLeft = create<{ left: Set<string> | null }>()(() => ({ left: null }));

/** Keys of what was left on purpose. Null until the list is here. */
export function useLeftKeys(): ReadonlySet<string> | null {
  const left = useLeft((state) => state.left);
  useEffect(() => {
    if (left) return;
    void api.leftEnds().then(
      (saved) => useLeft.setState({ left: new Set(saved.left) }),
      () => useLeft.setState({ left: new Set() }),
    );
  }, [left]);
  return left;
}

/** Loose ends, how many of them count, and those that were left on purpose. Null until the list of those is here. */
export function useLooseEnds(day: string): { ends: LooseEnd[]; count: number; left: string[] } | null {
  const ends = useVault((state) => endsOf(state, day));
  const left = useLeftKeys();
  return useMemo(() => {
    if (!left) return null;
    const open = ends.filter(({ key }) => !left.has(key));
    return { ends: open, count: countLoose(open), left: ends.filter(({ key }) => left.has(key)).map(({ key }) => key) };
  }, [ends, left]);
}

export async function leaveEnds(change: { add?: string[]; remove?: string[] }): Promise<void> {
  const before = useLeft.getState().left ?? new Set<string>();
  // The row goes at once. The vault remembers it a moment later.
  useLeft.setState({ left: new Set([...before, ...(change.add ?? [])].filter((key) => !change.remove?.includes(key))) });
  try {
    useLeft.setState({ left: new Set((await api.leaveEnds(change)).left) });
  } catch (error) {
    useLeft.setState({ left: before });
    throw error;
  }
}

/** Runs an action and tells what it did, with a way back. */
export async function tell(work: Promise<Done>): Promise<Done | null> {
  try {
    const done = await work;
    const action = { label: 'Undo', run: () => done.undo().catch((error: unknown) => toast(messageOf(error), { kind: 'error' })) };
    toast(done.message, { action: ON_PHONE && done.made ? undefined : action });
    return done;
  } catch (error) {
    toast(messageOf(error), { kind: 'error' });
    return null;
  }
}

/** Takes steps back, last one first. */
export const undoAll = (undos: Undo[]): Undo => async () => {
  for (const undo of undos.toReversed()) await undo();
};

/** Runs steps in order. If one fails, the ones before it are taken back. */
async function inSteps(steps: (() => Promise<Undo>)[]): Promise<Undo> {
  const undos: Undo[] = [];
  for (const step of steps) {
    try {
      undos.push(await step());
    } catch (error) {
      await undoAll(undos)().catch(() => {});
      throw error;
    }
  }
  return undoAll(undos);
}

const flush = async (path: NotePath): Promise<unknown> => unsaved.get(path)?.();

/** Changes the text of a note, also when someone saves it at the same moment. */
export async function editNote(path: NotePath, change: (content: string) => string): Promise<Undo> {
  await flush(path);
  for (let tries = 0; ; tries++) {
    const { content, meta } = await api.readNote(path);
    const next = change(content);
    if (next === content) return async () => {};
    try {
      const saved = await api.saveNote(path, next, meta.rev);
      applyNotes([saved], []);
      return async () => {
        await flush(path);
        const now = await api.readNote(path);
        const back = takeBack(now.content, content, next);
        if (back === null) throw new ApiFailure(409, 'changed', `"${titleOf(path)}" was changed since then, so it stays as it is.`);
        applyNotes([await api.saveNote(path, back, now.meta.rev)], []);
      };
    } catch (error) {
      if (!(error instanceof ApiFailure && error.code === 'changed') || tries > 2) throw error;
    }
  }
}

async function trash(path: NotePath): Promise<Undo> {
  await flush(path);
  const { ticket } = await api.trashNote(path);
  closeTab(path);
  applyNotes([], [path]);
  return async () => applyNotes([await api.restoreNote(ticket)], []);
}

async function move(from: NotePath, to: NotePath): Promise<Undo> {
  await Promise.all(Array.from(unsaved.values(), (save) => save()));
  followTabs((await api.move(from, to)).moved);
  return async () => followTabs((await api.move(to, from)).moved);
}

const resolver = (): Resolver => graphOf(useVault.getState().notes).resolve;
/** "Sales", "Sales / Towns" */
export const placeName = (folder: string): string => useVault.getState().settings.areas.find((area) => area.folder === folder)?.name ?? (folder.split('/').join(' / ') || 'the top folder');

/** Puts a note into a folder, with a new name if given. A taken name gets a number. */
export async function fileNote(path: NotePath, folder: string, title = titleOf(path)): Promise<Done> {
  const taken = new Set([...useVault.getState().notes.keys()].map((other) => other.toLowerCase()));
  taken.delete(path.toLowerCase());
  const to = freePath(folder, safeTitle(title), (wanted) => taken.has(wanted.toLowerCase()));
  if (to === path) return { message: `"${titleOf(to)}" stays where it is.`, path, undo: async () => {} };
  return { message: dirname(to) === dirname(path) ? `Renamed to "${titleOf(to)}".` : `Moved "${titleOf(to)}" to ${placeName(folder)}.`, path: to, undo: await move(path, to) };
}

export async function trashQuietly(path: NotePath): Promise<Done> {
  return { message: `Moved "${titleOf(path)}" to the trash.`, undo: await trash(path) };
}

/** Moves a whole folder, such as one that belongs to no area. */
export async function fileFolder(from: string, into: string): Promise<Done> {
  const to = join(into, titleOf(from));
  return { message: `Moved the folder "${titleOf(from)}" to ${placeName(into)}.`, undo: await move(from, to) };
}

/** Runs a step on the note of a day. If the note was only made for this, undo takes it away again. */
export async function onDailyNote(step: (path: NotePath) => Promise<Undo>, day = today()): Promise<{ path: NotePath; undo: Undo }> {
  const { made, ...note } = await api.daily(day);
  applyNotes([note], []);
  if (!made || ON_PHONE) return { path: note.path, undo: await step(note.path) };
  const { content } = await api.readNote(note.path);
  const undo = await step(note.path);
  const remove: Undo = async () => {
    // Somebody may have written in it since then, and that stays.
    if ((await api.readNote(note.path)).content === content) await trash(note.path);
  };
  return { path: note.path, undo: undoAll([remove, undo]) };
}

const onNote = async (into: NotePath | null, step: (path: NotePath) => Promise<Undo>): Promise<{ path: NotePath; undo: Undo }> =>
  into ? { path: into, undo: await step(into) } : onDailyNote(step);

const whereTo = (path: NotePath): string => (titleOf(path) === today() ? "today's note" : `"${titleOf(path)}"`);

/** Adds tasks to a note, or to today's note. */
export async function addTasks(tasks: NewTask[], into: NotePath | null = null): Promise<Done> {
  const { path, undo } = await onNote(into, (to) => editNote(to, (content) => insertTasks(content, tasks.map(taskLine).join('\n'))));
  return { message: `Added ${tasks.length === 1 ? `"${tasks[0]!.text}"` : plural(tasks.length, 'task')} to ${whereTo(path)}.`, path, undo };
}

/** Makes one task out of a whole note. The rest of its text goes below the task. */
export async function noteToTask(path: NotePath, task: NewTask, into: NotePath | null): Promise<Done> {
  await flush(path);
  const source = await api.readNote(path);
  const { path: target, undo } = await onNote(into, (to) => inSteps([() => editNote(to, (content) => insertTasks(content, taskFromNote(task, to, source, resolver()))), () => trash(path)]));
  return { message: `Added "${task.text}" to ${whereTo(target)}.`, path: target, undo };
}

/** Saves several thoughts at once: notes in a folder, tasks in today's note. */
export async function saveApart(texts: string[], tasks: NewTask[], folder: string): Promise<Done> {
  if (!texts.length) return addTasks(tasks);
  const notes = await saveThoughts(texts, folder);
  if (!tasks.length) return notes;
  try {
    const added = await addTasks(tasks);
    return { message: `${notes.message} ${added.message}`, path: notes.path, undo: undoAll([notes.undo, added.undo]), made: true };
  } catch (error) {
    await notes.undo().catch(() => {});
    throw error;
  }
}

/** Points links from some notes at another note. */
const relink = (from: Iterable<NotePath>, isOld: (target: string, from: NotePath) => boolean, to: NotePath): (() => Promise<Undo>)[] =>
  [...new Set(from)].map((path) => () => editNote(path, (content) => retarget(content, path, (target) => isOld(target, path), to, resolver())));

/** Adds a note to the end of another one. Links to it lead to the other note from now on. */
export async function mergeNote(path: NotePath, into: NotePath): Promise<Done> {
  await flush(path);
  const source = await api.readNote(path);
  const { notes, settings } = useVault.getState();
  const resolve = resolver();
  const day = toDay(new Date(source.meta.created));
  const daily = join(settings.folders.daily, `${day}.md`);
  const written = isDay(day) && notes.has(daily) && daily !== into ? `[[${day}]]` : shortDate(source.meta.created);
  const linking = (graphOf(notes).back.get(path) ?? []).map(({ from }) => from).filter((from) => from !== path);
  const undo = await inSteps([
    () => editNote(into, (content) => mergeInto(content, into, source, written, resolve)),
    ...relink(linking, (target, from) => resolve(target, from) === path, into),
    () => trash(path),
  ]);
  return { message: `Merged "${titleOf(path)}" into "${titleOf(into)}".`, path: into, undo };
}

/** Points a link that leads nowhere at a real note, in every note that has it. */
export async function fixLink({ target, from }: Extract<LooseEnd, { kind: 'link' }>, to: NotePath): Promise<Done> {
  const wrong = stripMd(target).toLowerCase();
  const paths = [...new Set(from.map((link) => link.from))];
  return { message: `"${target}" now leads to "${titleOf(to)}" in ${plural(paths.length, 'note')}.`, path: to, undo: await inSteps(relink(paths, (name) => stripMd(name).toLowerCase() === wrong, to)) };
}

/** Creates the note a broken link asks for, next to the note that links to it. */
export async function createMissing({ target, from }: Extract<LooseEnd, { kind: 'link' }>): Promise<Done> {
  const { settings } = useVault.getState();
  const near = dirname(from[0]!.from);
  const folder = target.includes('/') ? dirname(target) : near === settings.folders.daily ? settings.folders.inbox : near;
  const note = await api.createNote(join(folder, `${safeTitle(titleOf(target))}.md`), '', true);
  applyNotes([note], []);
  return { message: `Created "${note.title}" in ${placeName(note.folder)}.`, path: note.path, undo: () => trash(note.path) };
}

/** Adds a link from one note to another at its end. */
export async function linkNotes(from: NotePath, to: NotePath): Promise<Done> {
  return { message: `"${titleOf(from)}" now links to "${titleOf(to)}".`, path: from, undo: await editNote(from, (content) => addRelated(content, linkName(to, from, resolver()))) };
}

/** Saves thoughts as notes in one folder. */
export async function saveThoughts(texts: string[], folder: string): Promise<Done> {
  const notes: NoteMeta[] = [];
  const undo: Undo = async () => {
    await api.trashAll(notes.map(({ path }) => path));
    applyNotes([], notes.map(({ path }) => path));
  };
  try {
    for (const text of texts) {
      const { title, content } = readThought(text);
      notes.push(await api.createNote(join(folder, `${title}.md`), content, true));
    }
  } catch (error) {
    if (notes.length) await undo().catch(() => {});
    throw error;
  }
  applyNotes(notes, []);
  const what = notes.length === 1 ? `"${notes[0]!.title}"` : `${notes.length} notes`;
  return { message: `Saved ${what} to ${folder === useVault.getState().settings.folders.inbox ? 'the inbox' : placeName(folder)}.`, path: notes[0]?.path, undo, made: true };
}
