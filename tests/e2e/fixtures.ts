import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { start, type Running } from '../../server/main.ts';
import { WorkspaceList } from '../../server/workspaces/list.ts';
import { makeVault, type VaultKind } from '../helpers/browser.ts';

// Tests never look at the skills of the computer they run on. `fakeClaude()` puts invented ones in place.
process.env.ATLAS_CLAUDE_DIR ??= nodePath.join(os.tmpdir(), 'atlas-no-skills');
process.env.ATLAS_CLAUDE ??= nodePath.join(os.tmpdir(), 'atlas-no-claude');
// Nor do they read or write which plugins are switched on here.
process.env.ATLAS_CONFIG ??= nodePath.join(os.tmpdir(), 'atlas-test-config');

/**
 * Gives each test its own server and vault.
 * Change the vault with `test.use({ vault: { 'Inbox/A.md': 'text' } })`.
 * Tests use the finished build. Set ATLAS_DEV=1 to test the source files instead.
 */
export const test = base.extend<{ vault: VaultKind; listed: boolean; app: Running & { dir: string; aside: string; read: (path: string) => Promise<string> } }>({
  vault: ['sample', { option: true }],
  /** Gives the server a list of workspaces of its own. Folders for more of them go into `app.aside`. */
  listed: [false, { option: true }],
  app: async ({ vault, listed }, use) => {
    const dir = await makeVault(vault);
    const aside = await fs.realpath(await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-aside-')));
    process.env.ATLAS_STILL = '1';
    const list = listed ? await WorkspaceList.open(nodePath.join(aside, 'config')) : undefined;
    const app = await start({ vaultDir: dir, list, dev: process.env.ATLAS_DEV === '1' });
    await use({ ...app, dir, aside, read: (path) => fs.readFile(`${dir}/${path}`, 'utf8') });
    await app.close();
    for (const folder of [dir, aside]) await fs.rm(folder, { recursive: true, force: true });
  },
  baseURL: async ({ app }, use) => use(app.url),
  // A test also fails when the page reports an error nobody expected.
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await use(page);
    expect(errors, 'errors in the page').toEqual([]);
  },
});

export { expect };

/** Holds back the answer to one request, after the server has written it. */
export async function hold(page: Page, url: string): Promise<{ written: Promise<void>; release: () => void }> {
  let release = (): void => {};
  let ready = (): void => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const written = new Promise<void>((resolve) => (ready = resolve));
  await page.route(
    url,
    async (route) => {
      const response = await route.fetch();
      ready();
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { written, release };
}
