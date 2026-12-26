import * as fs from 'node:fs/promises';
import type { Ctx } from './context.ts';
import { openVault, type OpenVault } from './open.ts';
import { relationOf } from './workspaces/folders.ts';
import type { Workspace, WorkspaceList } from './workspaces/list.ts';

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
  #open: OpenVault;

  private constructor(open: OpenVault) {
    this.#open = open;
  }

  static async start(options: DeskOptions): Promise<Workspaces> {
    const { list, folder, usual, version, demo, log } = options;
    if (!list) return new Workspaces(await openVault((folder ?? usual)!, { version, demo }));
    if (folder === null) {
      let trouble: unknown;
      for (const one of [...list.all].sort((a, b) => Number(b.id === list.last) - Number(a.id === list.last))) {
        try {
          if (!(await fs.stat(one.folder).catch(() => null))?.isDirectory()) continue;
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
    const open = await openVault(one.folder, { version, ...known });
    const { info, vault } = open.ctx;
    const entry = known ?? { id: info.workspace, name: info.name, kind: info.kind, folder: vault.root };
    await list
      .change(({ first, workspaces }) => ({
        first: first ?? (workspaces.length ? null : entry.id),
        last: entry.id,
        workspaces: workspaces.some(({ id }) => id === entry.id) ? workspaces : [...workspaces, entry],
      }))
      .catch((error: unknown) => log(`The list of workspaces could not be saved. ${plain(error)}`));
    return new Workspaces(open);
  }

  get ctx(): Ctx {
    return this.#open.ctx;
  }

  close(): Promise<void> {
    return this.#open.close();
  }
}
