import type { NoteFile, NoteMeta, NotePath, Settings } from '../shared/types.ts';
import { areaOfPath } from '../shared/areas.ts';
import { followMoves, makeResolver } from '../shared/links.ts';
import { parseNote } from '../shared/parse.ts';
import { dirname, inFolder, isNote, titleOf } from '../shared/paths.ts';
import { conflict, notFound } from './http.ts';
import type { DiskNote, Vault } from './vault.ts';

export interface Change {
  changed: NoteMeta[];
  removed: NotePath[];
}

interface Entry {
  meta: NoteMeta;
  content: string;
  size: number;
  modified: number;
}

/** Runs at most `limit` jobs at once, so a big vault does not open thousands of files together. */
async function eachLimited<T>(items: T[], limit: number, job: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (const item of queue) await job(item);
    }),
  );
}

/** Every note in memory, kept in step with the files on disk. The files are always the truth. */
export class Notebook {
  readonly #vault: Vault;
  readonly #settings: () => Settings;
  readonly #entries = new Map<NotePath, Entry>();
  readonly #listeners = new Set<(change: Change) => void>();
  #folders: string[] = [];
  #turn: Promise<unknown> = Promise.resolve();

  constructor(vault: Vault, settings: () => Settings) {
    this.#vault = vault;
    this.#settings = settings;
  }

  get folders(): string[] {
    return this.#folders;
  }

  get size(): number {
    return this.#entries.size;
  }

  list(): NoteMeta[] {
    return Array.from(this.#entries.values(), (entry) => entry.meta);
  }

  /** Notes with their text, for search. */
  entries(): Iterable<{ meta: NoteMeta; content: string }> {
    return this.#entries.values();
  }

  peek(path: NotePath): { meta: NoteMeta; content: string } | undefined {
    return this.#entries.get(path);
  }

  has(path: NotePath): boolean {
    return this.#entries.has(path);
  }

  /** Called after notes change, whoever changed them. */
  onChange(listener: (change: Change) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Changes run one after the other, so two of them can never mix. */
  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job, job);
    this.#turn = run.catch(() => {});
    return run;
  }

  #tell(change: Change, foldersChanged = false): void {
    if (!change.changed.length && !change.removed.length && !foldersChanged) return;
    for (const listener of this.#listeners) listener(change);
  }

  #store(path: NotePath, disk: DiskNote): NoteMeta {
    const meta = parseNote({ path, ...disk, areas: this.#settings().areas });
    // `created:` in the note wins, because copying files resets the date on disk.
    const written = meta.props.created;
    const created = written instanceof Date || typeof written === 'string' ? new Date(written).getTime() : NaN;
    if (Number.isFinite(created)) meta.created = Math.min(created, meta.modified);
    // Saving replaces the file, and most systems then forget when the note was written.
    else meta.created = Math.min(meta.created, this.#entries.get(path)?.meta.created ?? Infinity);
    this.#entries.set(path, { meta, content: disk.content, size: Buffer.byteLength(disk.content), modified: disk.modified });
    return meta;
  }

  /** Reads what is new or different on disk. */
  rescan(): Promise<Change> {
    return this.#next(async () => {
      const { notes, folders } = await this.#vault.scan();
      const change: Change = { changed: [], removed: [] };
      const seen = new Set(notes.map((note) => note.path));
      for (const path of this.#entries.keys()) {
        if (seen.has(path)) continue;
        this.#entries.delete(path);
        change.removed.push(path);
      }
      const stale = notes.filter((note) => {
        const known = this.#entries.get(note.path);
        return !known || known.modified !== Math.round(note.modified) || known.size !== note.size;
      });
      await eachLimited(stale, 24, async ({ path }) => {
        const disk = await this.#vault.read(path).catch(() => null);
        if (!disk) return;
        const before = this.#entries.get(path)?.meta.rev;
        const meta = this.#store(path, disk);
        if (before !== meta.rev) change.changed.push(meta);
      });
      const foldersChanged = folders.join('\n') !== this.#folders.join('\n');
      this.#folders = folders;
      this.#tell(change, foldersChanged);
      return change;
    });
  }

  /** Works out areas again after the settings change. */
  regroup(): void {
    const { areas } = this.#settings();
    const changed: NoteMeta[] = [];
    for (const entry of this.#entries.values()) {
      const area = areaOfPath(entry.meta.path, areas);
      if (area === entry.meta.area) continue;
      entry.meta = { ...entry.meta, area };
      changed.push(entry.meta);
    }
    this.#tell({ changed, removed: [] });
  }

  async read(path: NotePath): Promise<NoteFile> {
    return this.#next(async () => {
      const disk = await this.#vault.read(path);
      const known = this.#entries.get(path);
      if (known?.meta.rev === disk.rev) return { meta: known.meta, content: disk.content };
      const meta = this.#store(path, disk);
      this.#tell({ changed: [meta], removed: [] });
      return { meta, content: disk.content };
    });
  }

  /**
   * Saves a note. `baseRev` is the version the edit started from; if the file changed
   * since then, nothing is written and the caller gets the current version to compare.
   */
  save(path: NotePath, content: string, baseRev: string | null): Promise<NoteMeta> {
    return this.#next(async () => {
      if (baseRev !== null) {
        const current = await this.#vault.read(path);
        if (current.rev !== baseRev) {
          const meta = this.#store(path, current);
          this.#tell({ changed: [meta], removed: [] });
          if (current.content === content) return meta;
          throw conflict('changed', `"${titleOf(path)}" changed somewhere else.`, { content: current.content, rev: current.rev });
        }
        if (current.content === content) return this.#store(path, current);
      }
      const meta = this.#store(path, await this.#vault.write(path, content));
      this.#tell({ changed: [meta], removed: [] });
      return meta;
    });
  }

  create(path: NotePath, content: string): Promise<NoteMeta> {
    return this.#next(async () => {
      const meta = this.#store(path, await this.#vault.create(path, content));
      this.#tell({ changed: [meta], removed: [] }, this.#noteFolder(path));
      return meta;
    });
  }

  trash(path: NotePath): Promise<string> {
    return this.#next(async () => {
      const ticket = await this.#vault.trash(path);
      this.#entries.delete(path);
      this.#tell({ changed: [], removed: [path] });
      return ticket;
    });
  }

  restore(ticket: string): Promise<NoteMeta> {
    return this.#next(async () => {
      const path = await this.#vault.restore(ticket);
      const meta = this.#store(path, await this.#vault.read(path));
      this.#tell({ changed: [meta], removed: [] }, this.#noteFolder(path));
      return meta;
    });
  }

  createFolder(path: string): Promise<void> {
    return this.#next(async () => {
      await this.#vault.createFolder(path);
      this.#tell({ changed: [], removed: [] }, this.#noteFolder(`${path}/x.md`));
    });
  }

  removeFolder(path: string): Promise<void> {
    return this.#next(async () => {
      await this.#vault.removeFolder(path);
      this.#folders = this.#folders.filter((folder) => folder !== path);
      this.#tell({ changed: [], removed: [] }, true);
    });
  }

  /** Moves or renames a note or a whole folder, and updates every link that pointed there. */
  move(from: string, to: string): Promise<{ moved: Record<NotePath, NotePath>; relinked: number }> {
    return this.#next(async () => {
      const isFile = isNote(from);
      const moved = new Map<NotePath, NotePath>();
      for (const path of this.#entries.keys()) {
        if (isFile ? path === from : inFolder(path, from)) moved.set(path, isFile ? to : to + path.slice(from.length));
      }
      if (isFile && !moved.size) throw notFound(`"${titleOf(from)}" is no longer there.`);
      const before = makeResolver(this.list());
      await this.#vault.move(from, to);

      const change: Change = { changed: [], removed: [] };
      for (const [old, now] of moved) {
        const entry = this.#entries.get(old)!;
        this.#entries.delete(old);
        if (!moved.has(now)) change.removed.push(old);
        this.#entries.set(now, { ...entry, meta: { ...entry.meta, path: now, title: titleOf(now), folder: dirname(now) } });
      }
      const after = makeResolver(this.list());
      const back = new Map(Array.from(moved, ([old, now]) => [now, old]));
      let relinked = 0;
      for (const [path, entry] of [...this.#entries]) {
        const old = back.get(path) ?? path;
        const content = followMoves(entry.content, { before: old, after: path }, moved, before, after);
        if (content !== entry.content) {
          // Read again right before writing, so an edit made in another app is not lost.
          const current = await this.#vault.read(path);
          const fresh = followMoves(current.content, { before: old, after: path }, moved, before, after);
          change.changed.push(this.#store(path, await this.#vault.write(path, fresh)));
          relinked++;
        } else if (path !== old) {
          change.changed.push(this.#store(path, await this.#vault.read(path)));
        }
      }
      this.#folders = (await this.#vault.scan()).folders;
      this.#tell(change, true);
      return { moved: Object.fromEntries(moved), relinked };
    });
  }

  /** Remembers the folders of a new note. Returns true when one of them is new. */
  #noteFolder(path: NotePath): boolean {
    const known = new Set(this.#folders);
    const before = known.size;
    for (let folder = dirname(path); folder; folder = dirname(folder)) known.add(folder);
    if (known.size === before) return false;
    this.#folders = [...known].sort((a, b) => a.localeCompare(b));
    return true;
  }
}
