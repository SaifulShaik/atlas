import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import type { WorkspaceKind } from '../../shared/types.ts';

export interface Workspace {
  /** Made from the folder, so it is the same again when the list is lost and the folder is added once more. */
  id: string;
  name: string;
  kind: WorkspaceKind;
  /** Real path on this computer. */
  folder: string;
}

interface Saved {
  /** The workspace that was there before there was a list. */
  first: string | null;
  /** The one that was open last. */
  last: string | null;
  workspaces: Workspace[];
}

export const MOST = 50;

export const idOf = (folder: string): string => createHash('sha256').update(folder).digest('hex').slice(0, 16);

export const cleanName = (input: unknown): string => (typeof input === 'string' ? input.normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, 60) : '');

export const readKind = (input: unknown): WorkspaceKind | null => (input === 'business' || input === 'personal' ? input : null);

/** Takes only what looks right. `whole` says that nothing was left out. */
export function readSaved(input: unknown): { saved: Saved; whole: boolean } {
  const from = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const entries = Array.isArray(from.workspaces) ? (from.workspaces as unknown[]) : [];
  const workspaces: Workspace[] = [];
  for (const entry of entries.slice(0, MOST)) {
    const { name, kind, folder } = (entry ?? {}) as Record<string, unknown>;
    const known = readKind(kind);
    const fine = typeof folder === 'string' && folder.length <= 1000 && !folder.includes('\0') && nodePath.isAbsolute(folder) && nodePath.resolve(folder) === folder && nodePath.dirname(folder) !== folder;
    if (!fine || !known || !cleanName(name)) continue;
    const id = idOf(folder);
    if (!workspaces.some((other) => other.id === id)) workspaces.push({ id, name: cleanName(name), kind: known, folder });
  }
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  return { saved: { first: text(from.first), last: text(from.last), workspaces }, whole: Array.isArray(from.workspaces) && workspaces.length === entries.length };
}
