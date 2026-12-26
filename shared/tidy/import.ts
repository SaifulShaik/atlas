import type { NoteMeta, NotePath } from '../types.ts';
import { followMoves, makeResolver, relativePath, rewriteLinks } from '../links.ts';
import { basename, dirname, freePath, join, safeTitle, titleOf } from '../paths.ts';

export interface OldNote {
  /** Where it was, such as "Old notes/Sales/Acme.txt". */
  path: string;
  content: string;
}

interface ImportOptions {
  /** Folder that takes the notes in, such as "Inbox". */
  folder: string;
  keepFolders: boolean;
  /** Notes that are already in the vault. */
  existing: Iterable<Pick<NoteMeta, 'path' | 'aliases'>>;
  /** Pictures and other files: where they were, and where they are now. */
  files?: Map<string, string>;
}

/** Notes, or text that can become one. */
export const isTextFile = (name: string): boolean => /\.(?:md|markdown|txt)$/i.test(name);
/** Pictures and documents a note can show or link to. */
export const isShownFile = (name: string): boolean => /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|pdf|mp[34]|m4a|mov|webm|wav|ogg|csv|xlsx?|docx?|pptx?)$/i.test(name);
/** Settings of other apps, such as ".obsidian", are not worth bringing along. */
export const isHiddenFile = (path: string): boolean => path.split('/').some((part) => part.startsWith('.') || part === 'node_modules' || part === '__MACOSX');

export const embed = (path: string): string => `![[${path}]]`;

const encode = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
const asNote = (path: string): string => path.replace(/\.(?:markdown|txt)$/i, '.md').replace(/\.md$/i, '.md');

/** Walks "../img/a.png" from a folder. */
function resolvePath(folder: string, relative: string): string {
  const parts = folder ? folder.split('/') : [];
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** Points pictures and other files at their new place. */
function followFiles(source: string, before: string, after: string, files: Map<string, string>): string {
  const find = (target: string): string | undefined => {
    const direct = files.get(resolvePath(dirname(before), target)) ?? files.get(target);
    if (direct) return direct;
    for (const [old, now] of files) if (old.toLowerCase().endsWith(`/${target.toLowerCase()}`)) return now;
    return undefined;
  };
  return rewriteLinks(source, (link) => (link.kind === 'wiki' && find(link.target)) || null).replace(/(!?\[[^\]\n]*\]\()(<[^>\n]+>|[^()\s]+)(?=[)\s])/g, (all, start: string, url: string) => {
    const now = find(decode(url.replace(/^<|>$/g, '')));
    return now ? `${start}${encode(relativePath(dirname(after), now))}` : all;
  });
}

/** Works out names and folders for imported notes. Links between them, and to their pictures, keep working. */
export function planImport(notes: OldNote[], { folder, keepFolders, existing, files = new Map() }: ImportOptions): { path: NotePath; content: string }[] {
  const known = [...existing];
  const taken = new Set(known.map(({ path }) => path.toLowerCase()));
  const moved = new Map<string, NotePath>();
  for (const { path } of notes) {
    const inside = keepFolders ? dirname(path).split('/').filter(Boolean).map((part) => safeTitle(part, 'Folder')) : [];
    const free = freePath(join(folder, ...inside), titleOf(asNote(path)), (wanted) => taken.has(wanted.toLowerCase()));
    taken.add(free.toLowerCase());
    moved.set(asNote(path), free);
  }
  const plain = (paths: Iterable<string>): { path: string; aliases: string[] }[] => Array.from(paths, (path) => ({ path, aliases: [] }));
  const before = makeResolver(plain(moved.keys()));
  const after = makeResolver([...known, ...plain(moved.values())]);
  return notes.map(({ path, content }) => {
    const old = asNote(path);
    const now = moved.get(old)!;
    const text = files.size ? followFiles(content, old, now, files) : content;
    return { path: now, content: followMoves(text, { before: old, after: now }, moved, before, after) };
  });
}

/** A note for pictures and files that no imported note shows. Null when there are none. */
export function pictureNote(notes: { content: string }[], files: string[], day: string): { title: string; content: string } | null {
  const text = notes.map(({ content }) => decode(content)).join('\n');
  const loose = files.filter((path) => !text.includes(path));
  if (!loose.length) return null;
  const title = loose.length === 1 ? basename(loose[0]!).replace(/\.\w+$/, '') : `${loose.length} files from ${day}`;
  return { title, content: `${loose.map(embed).join('\n\n')}\n` };
}
