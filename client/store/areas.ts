import type { Area } from '../../shared/types.ts';
import { moveNote, updateSettings } from './actions.ts';
import { dismissToast, toast, useUi } from './ui.ts';
import { useVault } from './vault.ts';

/** The message on screen that can still take the last change back. */
let last: { toast: number; message: string; before: Area[] } | null = null;
let turn: Promise<unknown> = Promise.resolve();

/**
 * Saves the areas, and renames a folder with them when `folder` is given. Undo takes both back.
 * The same change again, such as moving an area up step by step, is undone as one.
 * Changes wait for each other, so a quick second one never works with old areas.
 */
export function changeAreas(change: (areas: Area[]) => Area[], message: string | null, folder?: { from: string; to: string }): Promise<boolean> {
  const next = turn.then(() => save(change, message, folder));
  turn = next;
  return next;
}

async function save(change: (areas: Area[]) => Area[], message: string | null, folder?: { from: string; to: string }): Promise<boolean> {
  const { settings, folders } = useVault.getState();
  // A folder is made together with its first note, so there may be nothing to rename yet.
  const move = folder && folders.includes(folder.from) ? folder : undefined;
  if (move && !(await moveNote(move.from, move.to, { quiet: true }))) return false;
  if (!(await updateSettings({ areas: change(settings.areas) }))) {
    if (move) await moveNote(move.to, move.from, { quiet: true });
    return false;
  }
  const open = last && useUi.getState().toasts.some((item) => item.id === last?.toast) ? last : null;
  // Only the last change can go back on its own, so its message replaces the one before.
  if (open) dismissToast(open.toast);
  last = null;
  if (!message) return true;
  const before = open?.message === message && !move ? open.before : settings.areas;
  const back = move && { from: move.to, to: move.from };
  last = { message, before, toast: toast(message, { action: { label: 'Undo', run: () => changeAreas(() => before, null, back) } }) };
  return true;
}
