import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { WorkspaceKind } from '../../shared/types.ts';
import { configDir, putPrivate } from '../config.ts';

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

/**
 * The workspaces of this computer. The list lives outside every vault, next to the consent for plugins,
 * because a vault can come from somebody else. It only says where folders are. Losing it loses no note.
 */
export class WorkspaceList {
  readonly #file: string;
  #saved: Saved = { first: null, last: null, workspaces: [] };
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(file: string) {
    this.#file = file;
  }

  static async open(dir = configDir()): Promise<WorkspaceList> {
    const list = new WorkspaceList(nodePath.join(dir, 'workspaces.json'));
    // A list that cannot be read must not keep anybody from their notes. It is not written over either.
    await list.refresh().catch(() => {});
    return list;
  }

  get all(): Workspace[] {
    return this.#saved.workspaces;
  }

  get first(): string | null {
    return this.#saved.first;
  }

  get last(): string | null {
    return this.#saved.last;
  }

  find(id: string): Workspace | undefined {
    return this.all.find((workspace) => workspace.id === id);
  }

  /** Another Atlas on this computer may have changed the list. */
  refresh(): Promise<void> {
    return this.#next(async () => void (await this.#read()));
  }

  change(edit: (saved: Saved) => Partial<Saved>): Promise<void> {
    return this.#next(async () => {
      const broken = await this.#read();
      // A list that could not be read as a whole is put aside, so somebody can still look into it.
      if (broken !== null) await fs.writeFile(this.#file.replace(/json$/, `broken-${idOf(broken)}.json`), broken, { mode: 0o600 });
      this.#saved = { ...this.#saved, ...edit(this.#saved) };
      await putPrivate(this.#file, this.#saved);
    });
  }

  /** Returns the text of a list that is damaged, and null when all is well. */
  async #read(): Promise<string | null> {
    let text: string;
    try {
      text = await fs.readFile(this.#file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.#saved = { first: null, last: null, workspaces: [] };
      return null;
    }
    let value: unknown = null;
    try {
      value = JSON.parse(text);
    } catch {
      // Handled like a list with nothing right in it.
    }
    const { saved, whole } = readSaved(value);
    this.#saved = saved;
    return whole ? null : text;
  }

  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job, job);
    this.#turn = run.catch(() => {});
    return run;
  }
}
