import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

type Nudge = { do: string; you?: string; atlas?: string; on?: boolean; undo?: boolean; now?: boolean; mode?: string };
declare global {
  interface Window {
    nudges: Nudge[];
    voiceOrders: string[];
  }
}

/** A Mac app that only pretends, with the little figure at the edge of its screen. */
async function withFigure(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.nudges = [];
    window.voiceOrders = [];
    let mode = 'always';
    const atlasBuddy = {
      postMessage: async (nudge: Nudge) => {
        window.nudges.push(nudge);
        if (nudge.do === 'mode') mode = nudge.mode!;
        return { mode };
      },
    };
    const atlasVoice = {
      postMessage: async (order: { do: string; text?: string }) => {
        window.voiceOrders.push(order.do === 'say' ? `say ${order.text}` : order.do);
        if (order.do === 'begin') setTimeout(() => dispatchEvent(new CustomEvent('atlas:voice', { detail: { kind: 'state', state: 'listening' } })));
        return order.do === 'status' ? { mic: 'yes', lack: null, wake: true, onlyPlugged: false, language: 'English' } : order.do === 'voices' ? { voices: [], voice: null } : { problem: null };
      },
    };
    Object.assign(window, { webkit: { messageHandlers: { atlasBuddy, atlasVoice } } });
  });
}
const wish = (page: Page, detail: object): Promise<void> => page.evaluate((detail) => void dispatchEvent(new CustomEvent('atlas:buddy', { detail })), detail);
const shown = (page: Page): Promise<Nudge | undefined> => page.evaluate(() => window.nudges.findLast((nudge) => nudge.do === 'show'));
const did = (page: Page): Promise<string[]> => page.evaluate(() => window.nudges.map((nudge) => nudge.do));
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });

test.beforeEach(async ({ page }) => {
  await withFigure(page);
  await page.goto('/today');
  await expect.poll(() => did(page)).toContain('ready');
});

test('"Hey Atlas" is answered beside the other app, and not in the window', async ({ page }) => {
  await wish(page, { do: 'call', words: 'What time is it?' });
  await expect.poll(async () => (await shown(page))?.atlas).toMatch(/^It's /);
  expect(await shown(page)).toMatchObject({ you: 'What time is it?', on: true });
  expect(await page.evaluate(() => window.voiceOrders.some((order) => order.startsWith("say It's ")))).toBe(true);
  await expect(panel(page)).toBeHidden();
  // Nothing had to be opened, so the window stays behind.
  expect(await did(page)).not.toContain('window');
  await wish(page, { do: 'close' });
  await expect.poll(() => page.evaluate(() => window.nudges.at(-1))).toEqual({ do: 'close', now: false });
  expect(await page.evaluate(() => window.voiceOrders)).toContain('end');
});

test('typed words open no microphone, and can be taken back', async ({ page }) => {
  await wish(page, { do: 'say', words: 'Add a task to water the plants' });
  await expect.poll(async () => (await shown(page))?.undo).toBe(true);
  expect(await page.evaluate(() => window.voiceOrders)).not.toContain('begin');
  await wish(page, { do: 'undo' });
  await expect.poll(async () => (await shown(page))?.atlas).toContain('Taken back.');
  expect((await shown(page))?.undo).toBe(false);
});

test('the window comes to the front when there is something to see, and takes over on request', async ({ page }) => {
  await wish(page, { do: 'say', words: 'Open my calendar' });
  await expect(page).toHaveURL(/\/calendar/);
  expect(await did(page)).toContain('window');
  await expect.poll(async () => (await shown(page))?.atlas).toContain('calendar');
  await expect(panel(page)).toBeHidden();
  await wish(page, { do: 'window' });
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('log')).toContainText('Open my calendar');
  await expect.poll(() => page.evaluate(() => window.nudges.at(-1))).toEqual({ do: 'close', now: true });
});

test('the button in the window brings the conversation there instead of ending it', async ({ page }) => {
  await wish(page, { do: 'say', words: 'What day is it?' });
  await expect.poll(async () => (await shown(page))?.atlas).toMatch(/^It's /);
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page).getByRole('log')).toContainText('What day is it?');
});

test('the settings say when the figure is there', async ({ page }) => {
  await page.goto('/settings/talk');
  const choice = page.getByLabel('The little figure');
  await expect(choice).toHaveValue('always');
  await choice.selectOption('Only while we talk');
  await expect(choice).toHaveValue('talk');
  expect(await page.evaluate(() => window.nudges.at(-1))).toEqual({ do: 'mode', mode: 'talk' });
});
