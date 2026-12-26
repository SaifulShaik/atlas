import { join, safeTitle } from '../../../shared/paths.ts';
import { isHiddenFile, isShownFile, isTextFile, pictureNote, planImport } from '../../../shared/tidy.ts';
import type { NotePath } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { shortDate } from '../../lib/time.ts';
import { plural } from '../../lib/words.ts';
import { placeName, type Done } from '../../store/tidy.ts';
import { applyNotes, useVault } from '../../store/vault.ts';

export interface Picked {
  file: File;
  /** With the folders it was in: "Old notes/Sales/Acme.md". */
  path: string;
}

export interface Pile {
  notes: Picked[];
  shown: Picked[];
  /** Names of files that cannot be used. */
  other: string[];
}

export function sortFiles(picked: Picked[]): Pile {
  const visible = picked.filter(({ path }) => !isHiddenFile(path));
  return {
    notes: visible.filter(({ path }) => isTextFile(path)),
    shown: visible.filter(({ path }) => isShownFile(path)),
    other: visible.filter(({ path }) => !isTextFile(path) && !isShownFile(path)).map(({ file }) => file.name),
  };
}

export const hasFolders = ({ notes, shown }: Pile): boolean => [...notes, ...shown].some(({ path }) => path.includes('/'));

export const fromInput = (files: FileList): Picked[] => Array.from(files, (file) => ({ file, path: file.webkitRelativePath || file.name }));

async function walk(entry: FileSystemEntry): Promise<Picked[]> {
  const path = entry.fullPath.replace(/^\//, '');
  if (entry.isFile) return [{ path, file: await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)) }];
  if (isHiddenFile(path)) return [];
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const inside: FileSystemEntry[] = [];
  // The browser hands out a folder in parts of 100.
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!part.length) break;
    inside.push(...part);
  }
  return (await Promise.all(inside.map(walk))).flat();
}

/** Everything that was dropped, with whole folders opened. Call it during the drop: the list is empty afterwards. */
export function fromDrop({ items, files }: DataTransfer): Promise<Picked[]> {
  const entries = Array.from(items, (item) => (item.kind === 'file' ? item.webkitGetAsEntry() : null)).filter((entry) => entry !== null);
  return entries.length ? Promise.all(entries.map(walk)).then((found) => found.flat()) : Promise.resolve(fromInput(files));
}

/** Requests stay well below the limit of the server, also for long notes. */
const MOST_NOTES = 200;
const MOST_TEXT = 4_000_000;

function inParts<T extends { content: string }>(notes: T[]): T[][] {
  const parts: T[][] = [];
  let size = 0;
  for (const note of notes) {
    if (!parts.length || parts.at(-1)!.length >= MOST_NOTES || size + note.content.length > MOST_TEXT) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(note);
    size += note.content.length;
  }
  return parts;
}

/** Brings files in: text becomes notes, pictures and documents go to the files folder. */
export async function bringIn({ notes, shown }: Pile, folder: string, keepFolders: boolean, onProgress: (done: number, all: number) => void): Promise<Done> {
  const made: string[] = [];
  const added: NotePath[] = [];
  const undo = async (): Promise<void> => {
    const all = [...added, ...made];
    for (let i = 0; i < all.length; i += 500) await api.trashAll(all.slice(i, i + 500));
    applyNotes([], added);
  };
  const all = notes.length + shown.length;
  try {
    const files = new Map<string, string>();
    for (const { file, path } of shown) {
      const saved = await api.upload(file);
      made.push(saved.path);
      files.set(path, saved.path);
      onProgress(made.length, all);
    }
    const read = await Promise.all(notes.map(async ({ file, path }) => ({ path, content: await file.text(), modified: file.lastModified })));
    const planned = planImport(read, { folder, keepFolders, existing: useVault.getState().notes.values(), files }).map((note, i) => ({ ...note, modified: read[i]!.modified }));
    const pictures = pictureNote(planned, made, shortDate(Date.now()));
    const wanted = [...planned, ...(pictures ? [{ path: join(folder, `${safeTitle(pictures.title)}.md`), content: pictures.content, modified: Date.now() }] : [])];
    for (const part of inParts(wanted)) {
      const saved = await api.importNotes(part);
      added.push(...saved.map(({ path }) => path));
      applyNotes(saved, []);
      onProgress(made.length + added.length, all);
    }
  } catch (error) {
    await undo().catch(() => {});
    throw error;
  }
  const inbox = useVault.getState().settings.folders.inbox;
  const what = [notes.length && plural(notes.length, 'note'), shown.length && plural(shown.length, 'file')].filter(Boolean).join(' and ');
  return { message: `Added ${what} to ${folder === inbox ? 'the inbox' : placeName(folder)}.`, path: added[0], undo };
}
