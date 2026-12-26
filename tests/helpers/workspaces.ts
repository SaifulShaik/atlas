import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { start, type Running, type StartOptions } from '../../server/main.ts';
import { idOf, WorkspaceList } from '../../server/workspaces/list.ts';
// Sets the folders that keep tests away from this computer.
import './server.ts';

export interface TestDesk {
  app: Running;
  /** A temporary folder for everything. */
  root: string;
  /** Path of something in it. */
  at: (...parts: string[]) => string;
  /** The list as it is on disk. */
  list: () => Promise<{ first: string | null; last: string | null; workspaces: { id: string; name: string; kind: string; folder: string }[] }>;
  /** Sends a request as a page of the workspace that is open, or of another one. */
  api: <T = any>(method: string, path: string, body?: unknown, workspace?: string) => Promise<{ status: number; body: T }>;
  /** Opens another workspace, by its folder in `root`, and waits until nothing is left of the one before. */
  open: (folder: string) => Promise<void>;
  /** Stops the server and starts it again. */
  restart: (options?: Partial<StartOptions>) => Promise<void>;
  close: () => Promise<void>;
}

/** Starts a server with a list of its own. The first workspace is the folder "Business". */
export async function testDesk(files: Record<string, string> = {}, options: Partial<StartOptions> = {}): Promise<TestDesk> {
  const root = await fs.realpath(await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-desk-')));
  const at = (...parts: string[]): string => nodePath.join(root, ...parts);
  for (const [path, content] of Object.entries(files)) {
    await fs.mkdir(nodePath.dirname(at(path)), { recursive: true });
    await fs.writeFile(at(path), content);
  }
  const begin = async (change: Partial<StartOptions> = {}): Promise<Running> => start({ vaultDir: null, usual: at('Business'), list: await WorkspaceList.open(at('config')), log: () => {}, ...options, ...change });
  const desk: TestDesk = {
    app: await begin(),
    root,
    at,
    list: async () => JSON.parse(await fs.readFile(at('config', 'workspaces.json'), 'utf8')),
    api: async (method, path, body, workspace = desk.app.ctx.info.workspace) => {
      const response = await fetch(desk.app.url + path, {
        method,
        headers: { 'x-atlas': '1', 'x-atlas-workspace': workspace, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    open: async (folder) => {
      const { status, body } = await desk.api('POST', `/api/workspaces/${idOf(at(folder))}/open`, {});
      if (status !== 200) throw new Error(body.error.message);
      await desk.app.workspaces.cleared();
    },
    restart: async (change) => {
      await desk.app.close();
      desk.app = await begin(change);
    },
    close: async () => {
      await desk.app.close();
      await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
  return desk;
}
