import type { NotePath } from '../../shared/types.ts';
import { load, store } from '../lib/storage.ts';

const KEEP = 100;
let opened = new Map(load<[NotePath, number][]>('opened', []));

/** Remembers that a note is on screen now, for lists that start with recent notes. */
export function markOpened(path: NotePath): void {
  opened.delete(path);
  opened = new Map([[path, Date.now()] as const, ...opened].slice(0, KEEP));
  store('opened', [...opened]);
}

/** When this browser last opened the note, or 0. */
export const lastOpened = (path: NotePath): number => opened.get(path) ?? 0;
