import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { makeDemoVault } from '../../server/demo.ts';
import { PROJECT, start, type Running } from '../../server/main.ts';
import { sampleVault } from './sample.ts';
import { fakeClaude } from './skills.ts';

export type VaultKind = 'demo' | 'sample' | 'empty' | Record<string, string>;

export async function makeVault(kind: VaultKind): Promise<string> {
  if (kind === 'demo') return makeDemoVault(nodePath.join(PROJECT, 'templates/demo'));
  const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-test-'));
  const files = kind === 'sample' ? sampleVault() : kind === 'empty' ? {} : kind;
  for (const [path, content] of Object.entries(files)) {
    const full = nodePath.join(dir, path);
    await fs.mkdir(nodePath.dirname(full), { recursive: true });
    await fs.writeFile(full, content);
  }
  return dir;
}

/** At most two browsers at a time on one computer, also when several people or agents test at once. */
async function takeSlot(): Promise<{ slot: number; free: () => Promise<void> }> {
  const end = Date.now() + 5 * 60_000;
  for (;;) {
    for (const slot of [0, 1]) {
      const file = nodePath.join(os.tmpdir(), `atlas-browser-${slot}.lock`);
      const owner = Number(await fs.readFile(file, 'utf8').catch(() => ''));
      if (owner) {
        try {
          process.kill(owner, 0);
          continue;
        } catch {
          await fs.rm(file, { force: true });
        }
      }
      try {
        await fs.writeFile(file, String(process.pid), { flag: 'wx' });
        return { slot, free: () => fs.rm(file, { force: true }) };
      } catch {
        // Someone else was faster.
      }
    }
    if (Date.now() > end) throw new Error('No free browser slot after 5 minutes.');
    await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 300));
  }
}

export interface Look {
  page: Page;
  app: Running;
  /** Folder of the open vault. It is a throwaway copy. */
  dir: string;
  /** Saves a picture as `<out>/<name>.png` and returns its path. */
  shot: (name: string, options?: { full?: boolean; clip?: { x: number; y: number; width: number; height: number } }) => Promise<string>;
  /** Console errors and failed requests so far. */
  errors: string[];
}

export interface LookOptions {
  vault?: VaultKind;
  path?: string;
  theme?: 'dark' | 'light';
  size?: [number, number];
  /** Folder for pictures. */
  out?: string;
  reducedMotion?: boolean;
  /** Tests the finished build instead of the source files. */
  built?: boolean;
}

/**
 * Opens the app in Chrome with a throwaway vault, runs your steps and cleans up.
 * Files that change meanwhile do not reload the page.
 */
export async function withApp(options: LookOptions, steps: (look: Look) => Promise<void>): Promise<void> {
  const { vault = 'sample', path = '/', theme = 'dark', size = [1440, 900], out = nodePath.join(PROJECT, 'shots'), reducedMotion = false, built = false } = options;
  const { slot, free } = await takeSlot();
  // Pictures and tests show invented skills, never the ones of this computer.
  const claude = process.env.ATLAS_CLAUDE_DIR ? null : await fakeClaude();
  process.env.ATLAS_CONFIG ??= nodePath.join(os.tmpdir(), 'atlas-test-config');
  process.env.ATLAS_STILL = '1';
  process.env.ATLAS_CACHE = nodePath.join(PROJECT, `node_modules/.vite-${slot}`);
  let app: Running | undefined;
  let browser: Browser | undefined;
  let dir: string | undefined;
  const errors: string[] = [];
  try {
    dir = await makeVault(vault);
    app = await start({ vaultDir: dir, dev: !built, demo: vault === 'demo' });
    if (theme === 'light') await app.ctx.settings.update({ theme });
    browser = await chromium.launch({ channel: 'chrome', args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
    page.setDefaultTimeout(8000);
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(String(error.stack ?? error)));
    page.on('response', (response) => response.status() >= 400 && errors.push(`${response.status()} ${response.url()}`));
    await page.goto(app.url + path);
    await page.locator('#root > *').first().waitFor();
    await fs.mkdir(out, { recursive: true });
    await steps({
      page,
      app,
      dir,
      errors,
      shot: async (name, { full, clip } = {}) => {
        const file = nodePath.join(out, `${name}.png`);
        await page.screenshot({ path: file, fullPage: full, clip });
        return file;
      },
    });
  } finally {
    await browser?.close();
    await app?.close();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
    await claude?.remove();
    await free();
    if (errors.length) console.error(`Browser errors:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
  }
}
