import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { WorkspaceInfo } from '../shared/types.ts';
import type { Ctx } from './context.ts';
import { otherWorkspace } from './guard.ts';
import { badRequest, conflict, notFound } from './http.ts';
import { openVault, shownPath, type OpenVault } from './open.ts';
import { oddPlace, readFolder, relationOf } from './workspaces/folders.ts';
import { cleanName, idOf, MOST, readKind, type Workspace, type WorkspaceList } from './workspaces/list.ts';

export interface DeskOptions {
  /** The folder somebody asked for. Null opens the workspace that was open last. */
  folder: string | null;
  /** What to open when there is no workspace yet. */
  usual?: string;
  /** Null for the sample company and for tests: it stands alone and touches no list. */
  list: WorkspaceList | null;
  version: string;
  demo?: boolean;
  log: (message: string) => void;
}

/** What others may want to know: another workspace is open, the open one has a new name or kind, or one is off the list. */
export type DeskNews = { type: 'opened' } | { type: 'edited' } | { type: 'removed'; id: string };

/** The folders of all workspaces but one, as the list knows them at that moment. */
const allBut = (list: WorkspaceList, folder: string) => (): string[] => list.all.map((one) => one.folder).filter((other) => other !== folder);

const isFolder = async (folder: string): Promise<boolean> => (await fs.stat(folder).catch(() => null))?.isDirectory() ?? false;
const plain = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Two workspaces never share a folder, or one could read what belongs to the other. */
async function clash(folder: string, others: Pick<Workspace, 'name' | 'folder'>[]): Promise<string | null> {
  for (const { name, folder: other } of others) {
    const relation = await relationOf(folder, other);
    if (relation === 'same') return `"${name}" uses that folder already.`;
    if (relation === 'inside') return `That folder is inside "${name}". Choose one outside of it, so that the two stay apart.`;
    if (relation === 'around') return `"${name}" is inside that folder. Choose another one, so that the two stay apart.`;
  }
  return null;
}

/**
 * The same for an entry of the list. The list can be changed by hand and folders can turn into links, so this is
 * asked each time one opens. Of two that share a folder the older one stays open to use, or nobody could get in.
 */
async function clashInList(one: Workspace, all: Workspace[]): Promise<string | null> {
  const others: Workspace[] = [];
  const moved = await isMoved(one);
  for (const other of moved ? all : all.slice(0, all.indexOf(one))) if (other !== one && (moved || !(await isMoved(other)))) others.push(other);
  return clash(one.folder, others);
}

/** The list keeps real paths. When one leads somewhere else now, a link took its place. */
const isMoved = async ({ folder }: Workspace): Promise<boolean> => (await fs.realpath(folder).catch(() => folder)) !== folder;

/** Knows the workspaces of this computer and holds the one that is open. There is only ever one. */
export class Workspaces {
  readonly #options: DeskOptions;
  #open: OpenVault;
  /** Requests that are being answered, by the vault they work on. */
  readonly #guests = new Map<Ctx, Set<Promise<void>>>();
  /** Done when nothing is left of the vault that was open before. */
  #cleared: Promise<void> = Promise.resolve();
  #turn: Promise<unknown> = Promise.resolve();
  readonly #listeners = new Set<(news: DeskNews) => void>();

  private constructor(options: DeskOptions, open: OpenVault) {
    this.#options = options;
    this.#open = open;
  }

  static async start(options: DeskOptions): Promise<Workspaces> {
    const { list, folder, usual, version, demo, log } = options;
    if (!list) return new Workspaces(options, await openVault((folder ?? usual)!, { version, demo }));
    if (folder === null) {
      let trouble: unknown;
      for (const one of [...list.all].sort((a, b) => Number(b.id === list.last) - Number(a.id === list.last))) {
        try {
          if (!(await isFolder(one.folder))) continue;
          return await Workspaces.#begin(options, one);
        } catch (error) {
          trouble ??= error;
          log(`"${one.name}" could not be opened. ${plain(error)}`);
        }
      }
      if (trouble) throw trouble;
    }
    const asked = (folder ?? usual)!;
    const known: Workspace[] = [];
    for (const one of list.all) if ((await relationOf(asked, one.folder)) === 'same') known.push(one);
    return Workspaces.#begin(options, known[0] ?? { folder: asked });
  }

  /** Opens the first workspace and makes sure it is on the list. What is on its disk stays as it is. */
  static async #begin(options: DeskOptions, one: Workspace | { folder: string }): Promise<Workspaces> {
    const { version, log } = options;
    const list = options.list!;
    const known = 'id' in one ? one : undefined;
    const problem = known ? await clashInList(known, list.all) : await clash(one.folder, list.all);
    if (problem) throw new Error(problem);
    const open = await openVault(one.folder, { version, others: allBut(list, one.folder), ...known });
    const { info, vault } = open.ctx;
    const entry = known ?? { id: info.workspace, name: info.name, kind: info.kind, folder: vault.root };
    await list
      .change(({ workspaces }) => ({
        last: entry.id,
        workspaces: workspaces.some(({ id }) => id === entry.id) ? workspaces : [...workspaces, entry],
      }))
      .catch((error: unknown) => log(`The list of workspaces could not be saved. ${plain(error)}`));
    return new Workspaces(options, open);
  }

  get ctx(): Ctx {
    return this.#open.ctx;
  }

  onNews(listener: (news: DeskNews) => void): void {
    this.#listeners.add(listener);
  }

  #say(news: DeskNews): void {
    for (const listener of this.#listeners) listener(news);
  }

  /** Gives a request the open vault. It keeps that one to the end, also when another one opens meanwhile. */
  enter(): { ctx: Ctx; leave: () => void } {
    const { ctx } = this.#open;
    const guests = this.#guests.get(ctx) ?? new Set();
    this.#guests.set(ctx, guests);
    let leave!: () => void;
    const visit = new Promise<void>((resolve) => (leave = resolve));
    guests.add(visit);
    return {
      ctx,
      leave: () => {
        guests.delete(visit);
        leave();
      },
    };
  }

  /**
   * Closes the open workspace and opens another one. Until the new one is open nothing changes.
   * `from` is the vault the request was made for. With `stop`, runs that still work are stopped.
   */
  switchTo(id: string, from: Ctx, { stop = false }: { stop?: boolean } = {}): Promise<void> {
    return this.#next(async () => {
      const list = await this.#list();
      const stale = (): void => {
        if (this.ctx !== from) throw otherWorkspace();
      };
      stale();
      const one = list.find(id);
      if (!one) throw notFound('That workspace is not on the list any more.');
      if (id === from.info.workspace) return;
      const ask = (): void => {
        const count = from.runs.active().length;
        if (count && !stop) throw conflict('running', count === 1 ? 'A skill is still working here.' : `${count} skills are still working here.`, { count });
      };
      ask();
      if (!(await isFolder(one.folder))) throw conflict('missing', `The folder of "${one.name}" is not there. If it is on another drive, connect that first.`);
      const problem = await clashInList(one, list.all);
      if (problem) throw conflict('shared', problem);
      // Going back quickly: the same folder is never open twice.
      await this.#cleared;
      const next = await openVault(one.folder, { version: this.#options.version, others: allBut(list, one.folder), ...one });
      try {
        // A run may have started while the notes were read.
        ask();
        await Promise.all([from.runs.stopAll(), from.talk.end()]);
        // A new workspace looks like the one you come from. After that each keeps its own look.
        if (next.ctx.settings.fresh) await next.ctx.settings.update({ theme: from.settings.value.theme });
      } catch (error) {
        await next.close();
        throw error;
      }
      const before = this.#open;
      this.#open = next;
      this.#say({ type: 'opened' });
      before.ctx.events.leave();
      this.#cleared = this.#clear(before);
      await list.change(() => ({ last: id })).catch((error: unknown) => this.#options.log(`The list of workspaces could not be saved. ${plain(error)}`));
    });
  }

  /** Puts a folder on the list. It can be a new one or one that has notes. Nothing in it changes. */
  add(input: { name?: unknown; kind?: unknown; folder?: unknown }): Promise<WorkspaceInfo> {
    return this.#next(async () => {
      const list = await this.#list();
      const name = cleanName(input.name);
      const kind = readKind(input.kind);
      if (!name) throw badRequest('Give the workspace a name.');
      if (!kind) throw badRequest('Say if it is for business or personal.');
      const wanted = readFolder(input.folder);
      const problem = (await oddPlace(wanted)) ?? (await clash(wanted, list.all));
      if (problem) throw badRequest(problem);
      if (list.all.length >= MOST) throw badRequest(`${MOST} workspaces are the most Atlas can keep. Take one off the list first.`);
      const stat = await fs.stat(wanted).catch(() => null);
      if (stat && !stat.isDirectory()) throw badRequest('That is a file. Choose a folder.');
      if (!stat) {
        const parent = nodePath.dirname(wanted);
        if (!(await isFolder(parent))) throw badRequest(`There is no folder "${shownPath(parent)}". Check the path.`);
        await fs.mkdir(wanted);
      }
      const folder = await fs.realpath(wanted);
      const one: Workspace = { id: idOf(folder), name, kind, folder };
      await list.change(({ workspaces }) => ({ workspaces: [...workspaces.filter(({ id }) => id !== one.id), one] }));
      await this.#tell();
      return { id: one.id, name, kind, path: shownPath(folder), missing: false };
    });
  }

  /** Changes the name or the kind. The files stay where they are. */
  edit(id: string, input: { name?: unknown; kind?: unknown }): Promise<void> {
    return this.#next(async () => {
      const list = await this.#list();
      const one = list.find(id);
      if (!one) throw notFound('That workspace is not on the list any more.');
      const name = input.name === undefined ? one.name : cleanName(input.name);
      const kind = input.kind === undefined ? one.kind : readKind(input.kind);
      if (!name) throw badRequest('Give the workspace a name.');
      if (!kind) throw badRequest('Say if it is for business or personal.');
      await list.change(({ workspaces }) => ({ workspaces: workspaces.map((other) => (other.id === id ? { ...other, name, kind } : other)) }));
      const { info, settings, events } = this.ctx;
      if (id === info.workspace) {
        info.name = name;
        info.kind = kind;
        if (settings.value.name !== name) events.send({ type: 'settings', settings: await settings.update({ name }) });
        this.#say({ type: 'edited' });
      }
      await this.#tell();
    });
  }

  /** The settings gave the open workspace a name, so the list says the same. */
  named(ctx: Ctx): Promise<void> {
    return this.#next(async () => {
      const { workspace: id, name } = ctx.info;
      const { list } = this.#options;
      await list?.refresh();
      if (!list || !list.find(id) || list.find(id)!.name === name) return;
      await list.change(({ workspaces }) => ({ workspaces: workspaces.map((one) => (one.id === id ? { ...one, name } : one)) }));
      await this.#tell();
    }).catch((error: unknown) => this.#options.log(`The list of workspaces could not be saved. ${plain(error)}`));
  }

  /** Takes a workspace off the list. Its folder and everything in it stays. */
  remove(id: string): Promise<void> {
    return this.#next(async () => {
      const list = await this.#list();
      if (id === this.ctx.info.workspace) throw conflict('open', 'This workspace is open. Open another one first.');
      if (!list.find(id)) return;
      await list.change(({ workspaces }) => ({ workspaces: workspaces.filter((one) => one.id !== id) }));
      this.#say({ type: 'removed', id });
      await this.#tell();
    });
  }

  /** The list as pages show it. Alone there is none. */
  async all(): Promise<WorkspaceInfo[]> {
    const { list } = this.#options;
    if (!list) return [];
    // Reading must work also when the list cannot be read right now: then the last one known counts.
    await list.refresh().catch(() => {});
    return Promise.all(list.all.map(async ({ id, name, kind, folder }) => ({ id, name, kind, path: shownPath(folder), missing: !(await isFolder(folder)) })));
  }

  /** Resolves when nothing of a workspace that was open before is left. */
  async cleared(): Promise<void> {
    await this.#cleared;
  }

  async close(): Promise<void> {
    await this.#turn;
    await this.#cleared;
    await this.#open.close();
  }

  /** Lets requests for the old vault end first, so a save that is on its way is not lost. */
  async #clear(old: OpenVault): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const longest = new Promise<void>((resolve) => (timer = setTimeout(resolve, 10_000).unref()));
    await Promise.race([Promise.all(this.#guests.get(old.ctx) ?? []), longest]);
    clearTimeout(timer);
    this.#guests.delete(old.ctx);
    await old.close().catch((error: unknown) => this.#options.log(plain(error)));
  }

  async #tell(): Promise<void> {
    this.ctx.events.send({ type: 'workspaces', workspaces: await this.all() });
  }

  /** The newest list, or an error where there is none. */
  async #list(): Promise<WorkspaceList> {
    const { list } = this.#options;
    if (!list) throw conflict('alone', 'This folder was opened by itself, without your other workspaces. Start Atlas without a folder to change them.');
    await list.refresh();
    return list;
  }

  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job);
    this.#turn = run.catch(() => {});
    return run;
  }
}
