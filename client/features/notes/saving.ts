import { ApiFailure, messageOf } from '../../lib/api.ts';
import { mergeTexts } from './merge.ts';

export interface Version {
  content: string;
  rev: string;
}

/** Text that never reached the disk, with the version it started from. */
export interface Draft {
  content: string;
  /** Null when the file was gone. */
  base: Version | null;
  at: number;
}

export type SaveStatus =
  | { kind: 'saved' }
  /** Typed, and waiting for a short pause. */
  | { kind: 'changed' }
  | { kind: 'saving' }
  | { kind: 'failed'; reason: string }
  /** Both sides changed the same lines. Nothing is written until someone decides. */
  | { kind: 'conflict'; mine: string; theirs: Version }
  /** The file is no longer on disk. It only comes back when someone asks for it. */
  | { kind: 'gone' };

export interface SaverOptions {
  /** The text in the editor right now. */
  read: () => string;
  /** Shows another text in the editor without moving the cursor or the page. */
  show: (text: string) => void;
  /** Writes the file. Fails with code "changed" and the newer version when `baseRev` is old. */
  save: (content: string, baseRev: string | null, keepalive: boolean) => Promise<{ rev: string }>;
  load: () => Promise<Version>;
  /** Puts text where it survives a reload, or forgets it. */
  keep: (draft: Draft | null) => void;
  onStatus: (status: SaveStatus) => void;
  /** Two sets of changes were put together. */
  onMerge: () => void;
}

/** How long to wait after the last key before saving. */
const PAUSE = 600;

const lines = (text: string): string => text.replace(/\r\n?/g, '\n');

/**
 * Saves one note while someone types in it, and brings in what others change meanwhile.
 * It never overwrites a version it has not seen, and never drops text without asking.
 */
export class Saver {
  readonly #options: SaverOptions;
  /** The last version known to be on disk, or null when there is none. */
  #base: Version | null;
  #status: SaveStatus = { kind: 'saved' };
  #timer: ReturnType<typeof setTimeout> | undefined;
  #turn: Promise<unknown> = Promise.resolve();

  constructor(base: Version, options: SaverOptions) {
    this.#base = { ...base, content: lines(base.content) };
    this.#options = options;
  }

  get status(): SaveStatus {
    return this.#status;
  }

  get rev(): string | null {
    return this.#base?.rev ?? null;
  }

  /** Call after every edit. Saves once typing stops for a moment. */
  changed(): void {
    if (this.#status.kind === 'conflict') return;
    // A problem stays on screen until a save works again.
    if (this.#status.kind === 'saved' || this.#status.kind === 'saving') this.#set({ kind: 'changed' });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.save().catch(() => {}), PAUSE);
  }

  /** Writes what is in the editor now. Fails when that is not possible; the text is kept either way. */
  save(keepalive = false): Promise<void> {
    clearTimeout(this.#timer);
    return this.#next(() => this.#write(keepalive));
  }

  /** Last chance before the page goes away. */
  leave(): void {
    if (this.#options.read() === this.#base?.content) return;
    this.#keep();
    void this.save(true).catch(() => {});
  }

  /** Call when the file on disk may be newer than ours. */
  refresh(): Promise<void> {
    return this.#next(async () => {
      const theirs = await this.#options.load();
      if (theirs.rev !== this.rev) this.#meet(theirs);
    });
  }

  /** Call when the file disappeared. The text stays in the editor. */
  gone(): void {
    this.#base = null;
    clearTimeout(this.#timer);
    this.#keep();
    this.#set({ kind: 'gone' });
  }

  /** Brings back text that did not reach the disk last time. Returns false when there is nothing to bring back. */
  restore(draft: Draft): boolean {
    const now = this.#base;
    if (!now || draft.content === now.content) {
      this.#options.keep(null);
      return false;
    }
    this.#base = draft.base;
    this.#options.show(draft.content);
    this.#meet(now);
    return true;
  }

  /** Ends a conflict: writes ours over the other version, or takes the other version. Also puts a deleted note back. */
  decide(keep: 'mine' | 'theirs'): Promise<void> {
    const status = this.#status;
    if (status.kind === 'conflict') {
      this.#base = status.theirs;
      if (keep === 'theirs') this.#options.show(status.theirs.content);
    } else if (status.kind !== 'gone' || keep === 'theirs') return Promise.resolve();
    this.#status = { kind: 'changed' };
    return this.save();
  }

  /** Stops waiting. Does not save. */
  stop(): void {
    clearTimeout(this.#timer);
  }

  #set(status: SaveStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }

  #keep(): void {
    this.#options.keep({ content: this.#options.read(), base: this.#base, at: Date.now() });
  }

  /** Jobs run one after the other, so a save never overlaps with bringing in another version. */
  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job, job);
    this.#turn = run.catch(() => {});
    return run;
  }

  #settle(): void {
    this.#options.keep(null);
    this.#set({ kind: 'saved' });
  }

  async #write(keepalive: boolean): Promise<void> {
    if (this.#status.kind === 'conflict') throw new ApiFailure(409, 'conflict', 'This note has two versions. Choose one first.');
    if (this.#status.kind === 'gone') {
      this.#keep();
      throw new ApiFailure(404, 'not_found', 'This note is no longer in its folder. Put it back first.');
    }
    const content = this.#options.read();
    if (content === this.#base?.content) {
      this.#settle();
      return;
    }
    if (this.#status.kind !== 'failed') this.#set({ kind: 'saving' });
    try {
      const { rev } = await this.#options.save(content, this.rev, keepalive);
      this.#base = { content, rev };
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'changed') {
        this.#meet(error.details as Version);
        return this.#write(keepalive);
      }
      if (error instanceof ApiFailure && error.code === 'not_found') this.gone();
      else {
        this.#keep();
        this.#set({ kind: 'failed', reason: messageOf(error) });
      }
      throw error;
    }
    // Someone may have typed on while the file was written. That text has its own timer.
    if (this.#options.read() === content) this.#settle();
    else this.#set({ kind: 'changed' });
  }

  /** Puts a version from outside together with what is in the editor. */
  #meet(version: Version): void {
    const theirs = { ...version, content: lines(version.content) };
    const mine = this.#options.read();
    const base = this.#base?.content ?? '';
    const merged = mergeTexts(base, mine, theirs.content);
    if (merged === null) {
      clearTimeout(this.#timer);
      this.#keep();
      this.#set({ kind: 'conflict', mine, theirs });
      return;
    }
    this.#base = theirs;
    if (merged !== mine) this.#options.show(merged);
    if (merged === theirs.content) {
      this.#settle();
      return;
    }
    this.#status = { kind: 'saved' };
    this.changed();
    if (merged !== mine) this.#options.onMerge();
  }
}
