/**
 * Measures what Atlas costs while nobody does anything: processor time and memory of the page, the graphics process and the server.
 * Needs a finished build, takes about four minutes and opens no window. The notes are the sample company, in a throwaway folder.
 *   npm run build && node scripts/measure.ts
 *   node scripts/measure.ts --root ../another-copy-of-atlas --seconds 30
 *   node scripts/measure.ts --talk      only a conversation in front of the brain, with a voice that only pretends
 */
import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import nodePath from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { fakeClaude } from '../tests/helpers/skills.ts';

const { values } = parseArgs({ options: { root: { type: 'string', default: nodePath.join(import.meta.dirname, '..') }, seconds: { type: 'string', default: '20' }, talk: { type: 'boolean' } } });
const seconds = Number(values.seconds);
const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time * 1000));

const claude = await fakeClaude();
const server = spawn(process.execPath, [nodePath.join(values.root, 'bin/atlas.mjs'), '--demo', '--no-open', '--port', '0'], {
  env: { ...process.env, ATLAS_CONFIG: nodePath.join(os.tmpdir(), 'atlas-test-config') },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const url = await new Promise<string>((resolve, reject) => {
  server.stdout.on('data', (data) => {
    const found = /http:\/\/127\.0\.0\.1:\d+/.exec(String(data));
    if (found) resolve(found[0]);
  });
  server.on('exit', () => reject(new Error('The server did not start.')));
});
const browser = await chromium.launch({ channel: 'chrome', args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] });

try {
  const machine = await browser.newBrowserCDPSession();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const inside = await page.context().newCDPSession(page);
  // Counts what the page draws.
  await page.addInitScript(() => {
    const counts = Object.assign(window, { asked: 0, drawn: 0, gaps: [] as number[] });
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) => {
      counts.asked++;
      return ask((now) => {
        const began = performance.now();
        run(now);
        counts.gaps.push(performance.now() - began);
      });
    };
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...all) {
      counts.drawn++;
      draw.apply(this, all);
    };
  });

  /** Processor seconds since the start, and memory in MB, for each kind of process. */
  const read = async (): Promise<Record<string, { time: number; memory: number }>> => {
    const { processInfo } = (await machine.send('SystemInfo.getProcessInfo')) as { processInfo: { type: string; id: number; cpuTime: number }[] };
    const found: Record<string, { time: number; memory: number }> = {};
    const ps = (what: string, id: number): string => execFileSync('ps', ['-o', `${what}=`, '-p', String(id)], { encoding: 'utf8' }).trim();
    for (const { type, id, cpuTime } of [...processInfo, { type: 'server', id: server.pid!, cpuTime: -1 }]) {
      const one = (found[type] ??= { time: 0, memory: 0 });
      one.time += cpuTime < 0 ? ps('time', id).split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : cpuTime;
      one.memory += Number(ps('rss', id)) / 1024;
    }
    return found;
  };
  const drawn = (): Promise<{ asked: number; drawn: number }> => page.evaluate(() => ({ asked: (window as never as { asked: number }).asked, drawn: (window as never as { drawn: number }).drawn }));
  /** Milliseconds the page works for one frame, in the middle and for the slowest of a hundred. */
  const gaps = (): Promise<Record<string, number>> =>
    page.evaluate(() => {
      const { gaps } = window as never as { gaps: number[] };
      const sorted = gaps.toSorted((a, b) => a - b);
      const at = (share: number): number => Number((sorted[Math.floor(sorted.length * share)] ?? 0).toFixed(2));
      return { 'ms a frame': at(0.5), 'slowest 1 %': at(0.99) };
    });
  const rows: Record<string, Record<string, number>> = {};
  const measure = async (name: string, meanwhile = (): Promise<void> => wait(seconds)): Promise<void> => {
    const [before, framesBefore] = [await read(), await drawn()];
    await page.evaluate(() => void (window as never as { gaps: number[] }).gaps.splice(0));
    await meanwhile();
    const [after, frames] = [await read(), await drawn()];
    const share = (type: string): number => Number(((((after[type]?.time ?? 0) - (before[type]?.time ?? 0)) / seconds) * 100).toFixed(1));
    const memory = (type: string): number => Math.round(after[type]?.memory ?? 0);
    rows[name] = {
      'page %': share('renderer'),
      'graphics %': share('GPU'),
      'server %': share('server'),
      'page MB': memory('renderer'),
      'graphics MB': memory('GPU'),
      'server MB': memory('server'),
      'draws/s': Number(((frames.drawn - framesBefore.drawn) / seconds).toFixed(1)),
      'frames/s': Number(((frames.asked - framesBefore.asked) / seconds).toFixed(1)),
      ...(await gaps()),
    };
  };
  const heap = async (): Promise<string> => {
    await inside.send('HeapProfiler.collectGarbage');
    const { usedSize, backingStorageSize = 0 } = (await inside.send('Runtime.getHeapUsage')) as { usedSize: number; backingStorageSize?: number };
    return `${(usedSize / 1e6).toFixed(1)} MB and ${(backingStorageSize / 1e6).toFixed(1)} MB in arrays`;
  };
  /** Another view, without loading the page again. */
  const go = (name: string): Promise<void> => page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name }).click();

  if (values.talk) {
    // The Mac app, as far as the page can tell. Nothing listens.
    await page.addInitScript(() => {
      const status = { mic: 'yes', lack: null, language: 'English', wake: false };
      const atlasVoice = { postMessage: async (order: { do: string }) => (order.do === 'status' ? status : { problem: null }) };
      Object.assign(window, { webkit: { messageHandlers: { atlasVoice } } });
    });
    await page.goto(url);
    await page.locator('canvas').first().waitFor();
    await wait(2);
    await measure('Brain turns by itself');
    await page.keyboard.press('ControlOrMeta+.');
    await page.getByRole('button', { name: 'Talk out loud' }).click();
    const tell = (detail: object): Promise<void> => page.evaluate((detail) => void dispatchEvent(new CustomEvent('atlas:voice', { detail })), detail);
    /** Loud and quiet the way words are, ten times a second. */
    const speak = async (): Promise<void> => {
      await page.evaluate((time) => {
        const began = performance.now();
        const timer = setInterval(() => {
          const at = performance.now() - began;
          if (at > time) return clearInterval(timer);
          const level = Math.max(0, Math.sin(at / 130)) * (0.6 + 0.4 * Math.sin(at / 900));
          dispatchEvent(new CustomEvent('atlas:voice', { detail: { kind: 'level', level } }));
        }, 100);
      }, seconds * 1000);
      await wait(seconds);
    };
    await tell({ kind: 'state', state: 'listening' });
    await wait(2);
    await measure('Listening, nobody speaks');
    await measure('Listening to a voice', speak);
    await tell({ kind: 'state', state: 'thinking' });
    await wait(1);
    await measure('Thinking');
    await tell({ kind: 'state', state: 'speaking' });
    await measure('Speaking', speak);
    await page.keyboard.press('Escape');
    await wait(2);
    await measure('After the talk');
    console.table(rows);
  } else {
    const loaded: { name: string; size: number }[] = [];
    page.on('response', async (response) => {
      const size = (await response.body().catch(() => null))?.length ?? 0;
      loaded.push({ name: new URL(response.url()).pathname, size });
    });
    await page.goto(`${url}/today`);
    await wait(3);
    console.log(`Today loads ${loaded.length} files, ${Math.round(loaded.reduce((sum, { size }) => sum + size, 0) / 1024)} KB unpacked:`);
    for (const { name, size } of loaded.sort((a, b) => b.size - a.size).slice(0, 14)) console.log(`  ${String(Math.round(size / 1024)).padStart(5)} KB  ${name}`);
    console.log(`Heap on Today: ${await heap()}`);
    await measure('Today');

    await go('Brain');
    await page.locator('canvas').first().waitFor();
    await wait(2);
    await measure('Brain, just opened');
    await wait(20);
    await measure('Brain, left alone');
    console.log(`Heap on the brain: ${await heap()}`);
    // A browser without a window never hides a page, so the page is told that it is hidden.
    const hide = (hidden: boolean): Promise<void> =>
      page.evaluate((away) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: away });
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: away ? 'hidden' : 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await hide(true);
    await wait(1);
    await measure('Brain, hidden');
    await hide(false);
    await go('Today');
    await wait(1);
    console.log(`Heap on Today after the brain: ${await heap()}`);
    await measure('Today, after the brain');
    await go('Company');
    await wait(30);
    await measure('Company, left alone');
    await page.goto(`${url}/note/Strategy/Pricing.md`);
    await wait(3);
    await measure('A note');
    console.table(rows);
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await claude.remove();
}
