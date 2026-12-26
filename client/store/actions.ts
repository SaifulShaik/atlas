import type { NoteMeta, NotePath, Task } from '../../shared/types.ts';
import { dirname, join, safeTitle, titleOf, titleProblem } from '../../shared/paths.ts';
import { currentRoute, go } from '../app/router.ts';
import { api, messageOf, type SettingsPatch, type TaskChange } from '../lib/api.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { today } from '../lib/time.ts';
import { closeTab, followTabs, openNote } from './tabs.ts';
import { askText, toast } from './ui.ts';
import { applyNotes, useVault } from './vault.ts';

/** Editors with unsaved text put a save function here, so nothing is lost when a note moves. */
export const unsaved = new Map<NotePath, () => Promise<unknown>>();

const flush = async (path?: NotePath): Promise<void> => {
  if (path) await unsaved.get(path)?.();
  else await Promise.all(Array.from(unsaved.values(), (save) => save()));
};

/** Runs an action and shows what went wrong if it fails. Returns null then. */
export async function attempt<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    toast(messageOf(error), { kind: 'error' });
    return null;
  }
}

export async function createNote(folder: string, title = 'Untitled', content = '', { open = true, newTab = false } = {}): Promise<NoteMeta | null> {
  if (ON_PHONE && title === 'Untitled') {
    // A phone cannot rename a note later, so it is asked for the name first.
    const name = await askText({ title: 'New note', label: 'Name', confirm: 'Create the note', check: titleProblem });
    if (!name) return null;
    title = name;
  }
  return attempt(async () => {
    const note = await api.createNote(join(folder, `${safeTitle(title)}.md`), content, true);
    applyNotes([note], []);
    if (open) openNote(note.path, { newTab });
    return note;
  });
}

/** Moves a note to the trash and offers to bring it back. */
export async function trashNote(path: NotePath): Promise<boolean> {
  const done = await attempt(async () => {
    await flush(path);
    const { ticket } = await api.trashNote(path);
    const route = currentRoute();
    const wasOpen = route.view === 'note' && route.path === path;
    closeTab(path);
    applyNotes([], [path]);
    toast(`Moved "${titleOf(path)}" to the trash.`, {
      action: {
        label: 'Undo',
        run: () =>
          attempt(async () => {
            const note = await api.restoreNote(ticket);
            applyNotes([note], []);
            if (wasOpen) openNote(note.path, { newTab: true });
          }),
      },
    });
    return true;
  });
  return done ?? false;
}

/** Moves or renames a note or a folder. Every link to it is updated. */
export async function moveNote(from: string, to: string, { quiet = false } = {}): Promise<boolean> {
  const done = await attempt(async () => {
    await flush();
    const { moved, relinked } = await api.move(from, to);
    followTabs(moved);
    if (!quiet) {
      const what = dirname(from) === dirname(to) ? `Renamed to "${titleOf(to)}"` : `Moved to ${dirname(to) || 'the top folder'}`;
      const links = relinked ? ` and updated ${relinked} ${relinked === 1 ? 'note that links' : 'notes that link'} to it` : '';
      toast(`${what}${links}.`, { action: { label: 'Undo', run: () => moveNote(to, from, { quiet: true }) } });
    }
    return true;
  });
  return done ?? false;
}

export const renameNote = (path: NotePath, title: string): Promise<boolean> => moveNote(path, join(dirname(path), `${title.trim()}.md`));

export async function changeTask(task: Pick<Task, 'path' | 'line' | 'text'>, change: TaskChange): Promise<boolean> {
  const done = await attempt(async () => {
    await flush(task.path);
    applyNotes([await api.changeTask(task, change)], []);
    return true;
  });
  return done ?? false;
}

export async function openDaily(day = today()): Promise<void> {
  await attempt(async () => {
    const note = await api.daily(day);
    applyNotes([note], []);
    openNote(note.path);
  });
}

export async function updateSettings(patch: SettingsPatch): Promise<boolean> {
  const done = await attempt(async () => {
    const settings = await api.saveSettings(patch);
    useVault.setState(({ info }) => ({ settings, info: { ...info, name: settings.name } }));
    return true;
  });
  return done ?? false;
}

/** Opens a note by the name written in a link. Offers to create it when it does not exist. */
export function openLink(target: string, from: NotePath | undefined, resolve: (target: string, from?: NotePath) => NotePath | null, newTab = false): void {
  const path = resolve(target, from);
  if (path) {
    openNote(path, { newTab });
    return;
  }
  const { settings } = useVault.getState();
  const folder = target.includes('/') ? dirname(target) : from ? dirname(from) : settings.folders.inbox;
  toast(`There is no note called "${titleOf(target)}" yet.`, { action: { label: 'Create it', run: () => createNote(folder, titleOf(target), '', { newTab }) } });
}

export const showInBrain = (path: NotePath): void => go({ view: 'brain', note: path });
