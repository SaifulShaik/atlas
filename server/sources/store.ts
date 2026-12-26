import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import type { NotePath, SourceId, SourceInfo } from '../../shared/types.ts';
import { configDir, getPrivate, putPrivate } from '../config.ts';
import { badRequest } from '../http.ts';
import { asObject, asText, type Item } from './connector.ts';
import { folderAddress, folderId } from './drive.ts';

/** What Atlas remembers about a page it has read, so that the next time only what is new is read. */
export interface Known {
  /** When it was changed last, or null when the source does not say. */
  changed: string | null;
  /** Of its text. */
  hash: string;
  readAt: number;
  /** The note made from it, and its version at that time. */
  path: NotePath | null;
  rev: string | null;
}

interface Source {
  on: boolean;
  folder: string | null;
  known: Map<string, Known>;
  /** Pages that were found below others, but there was no more room to read them. No list names them. */
  later: Item[];
}

const readItems = (value: unknown): Item[] =>
  (Array.isArray(value) ? value.map(asObject) : []).map(({ id, title, url }) => ({ id: asText(id), title: asText(title), url: asText(url), changed: null })).filter(({ id, url }) => id && url.startsWith('https://'));

const IDS: SourceId[] = ['notion', 'drive'];
export const sourceId = (value: unknown): SourceId => {
  const id = IDS.find((one) => one === value);
  if (!id) throw badRequest('Atlas can read Notion and Google Drive.');
  return id;
};

/**
 * Which sources one workspace may read, and what was read already.
 *
 * It lives outside the vault, like the yes for plugins: a vault can come from somebody else and must not switch on
 * anything. Each vault has its own file, so nothing is shared between business and private life.
 */
export class SourceStore {
  readonly #vault: string;
  readonly #file: string;
  readonly #sources: Record<SourceId, Source> = { notion: { on: false, folder: null, known: new Map(), later: [] }, drive: { on: false, folder: null, known: new Map(), later: [] } };
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(vault: string) {
    this.#vault = vault;
    this.#file = nodePath.join(configDir(), 'sources', `${createHash('sha256').update(vault).digest('hex').slice(0, 32)}.json`);
  }

  static async open(vault: string): Promise<SourceStore> {
    const store = new SourceStore(vault);
    const saved = await getPrivate(store.#file);
    if (saved?.vault !== vault) return store;
    for (const id of IDS) {
      const from = asObject(asObject(saved.sources)[id]);
      const folder = folderId(folderAddress(asText(from.folder)));
      const known = Object.entries(asObject(from.known)).map(([key, value]): [string, Known] => {
        const { changed, hash, readAt, path, rev } = asObject(value);
        return [key, { changed: asText(changed) || null, hash: asText(hash), readAt: typeof readAt === 'number' ? readAt : 0, path: asText(path) || null, rev: asText(rev) || null }];
      });
      store.#sources[id] = { on: from.on === true && (id !== 'drive' || !!folder), folder: id === 'drive' ? folder : null, known: new Map(known), later: readItems(from.later) };
    }
    return store;
  }

  info(): Record<SourceId, SourceInfo> {
    const one = ({ on, folder, known }: Source): SourceInfo => ({ on, read: known.size, folder: folder && folderAddress(folder) });
    return { notion: one(this.#sources.notion), drive: one(this.#sources.drive) };
  }

  /** The folder of Google Drive that may be read, by its id. */
  get folder(): string | null {
    return this.#sources.drive.folder;
  }

  isOn(id: SourceId): boolean {
    return this.#sources[id].on;
  }

  /** Switches a source on or off. Google Drive needs the address of its one folder. */
  async set(id: SourceId, { on, folder }: { on?: unknown; folder?: unknown }): Promise<void> {
    const source = this.#sources[id];
    let next = source.folder;
    if (id === 'drive' && typeof folder === 'string') {
      next = folderId(folder);
      if (!next) throw badRequest('That is not the address of a folder in Google Drive. Open the folder there and copy the address from the browser.');
    }
    if (on === true && id === 'drive' && !next) throw badRequest('Give the address of the folder first.');
    // What was read in another folder says nothing about this one.
    if (next !== source.folder) source.known.clear();
    Object.assign(source, { folder: next, on: typeof on === 'boolean' ? on : source.on });
    await this.#save();
  }

  known(id: SourceId): ReadonlyMap<string, Known> {
    return this.#sources[id].known;
  }

  later(id: SourceId): Item[] {
    return this.#sources[id].later;
  }

  async keepForLater(id: SourceId, items: Item[]): Promise<void> {
    this.#sources[id].later = items;
    await this.#save();
  }

  async remember(id: SourceId, pages: Iterable<[string, Partial<Known>]>): Promise<void> {
    const { known } = this.#sources[id];
    for (const [key, part] of pages) known.set(key, { changed: null, hash: '', readAt: Date.now(), path: null, rev: null, ...known.get(key), ...part });
    await this.#save();
  }

  /** Everything counts as new again. The notes stay. */
  async forget(id: SourceId): Promise<void> {
    this.#sources[id].known.clear();
    this.#sources[id].later = [];
    await this.#save();
  }

  /** Writes run one after the other, so an older state never lands on top of a newer one. */
  #save(): Promise<void> {
    const write = (): Promise<void> =>
      putPrivate(this.#file, {
        vault: this.#vault,
        sources: Object.fromEntries(IDS.map((id) => [id, { on: this.#sources[id].on, folder: this.#sources[id].folder, later: this.#sources[id].later, known: Object.fromEntries(this.#sources[id].known) }])),
      });
    const turn = this.#turn.then(write, write);
    this.#turn = turn.catch(() => {});
    return turn;
  }
}
