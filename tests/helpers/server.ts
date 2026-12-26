import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { start, type Running } from '../../server/main.ts';

export interface TestServer extends Running {
  dir: string;
  /** Sends a request the way the app does. Objects become JSON. */
  api: <T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: T }>;
  read: (path: string) => Promise<string>;
  write: (path: string, content: string) => Promise<void>;
}

/** Tests never look at the skills of the computer they run on. `fakeClaude()` puts invented ones in place. */
process.env.ATLAS_CLAUDE_DIR ??= nodePath.join(os.tmpdir(), 'atlas-no-skills');
process.env.ATLAS_CLAUDE ??= nodePath.join(os.tmpdir(), 'atlas-no-claude');
// Nor do they read or write which plugins are switched on here.
process.env.ATLAS_CONFIG ??= nodePath.join(os.tmpdir(), 'atlas-test-config');

/** Starts a real server on a free port with its own temporary vault, or with the one in `folder`. */
export async function testServer(files: Record<string, string> = {}, folder?: string): Promise<TestServer> {
  const dir = folder ?? (await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-test-')));
  const write = async (path: string, content: string): Promise<void> => {
    await fs.mkdir(nodePath.dirname(nodePath.join(dir, path)), { recursive: true });
    await fs.writeFile(nodePath.join(dir, path), content);
  };
  for (const [path, content] of Object.entries(files)) await write(path, content);
  const running = await start({ vaultDir: dir, log: () => {} });
  return {
    ...running,
    dir,
    write,
    read: (path) => fs.readFile(nodePath.join(dir, path), 'utf8'),
    api: async (method, path, body, headers = {}) => {
      const response = await fetch(running.url + path, {
        method,
        headers: { 'x-atlas': '1', 'x-atlas-workspace': running.ctx.info.workspace, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    close: async () => {
      await running.close();
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

/** Waits until `check` stops failing, for things that happen shortly after an action. */
export async function eventually(check: () => void | Promise<void>, timeout = 3000): Promise<void> {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
