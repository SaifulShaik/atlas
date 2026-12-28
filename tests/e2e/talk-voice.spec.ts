import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

declare global {
  interface Window {
    orders: { do: string; text?: string; hints?: string[] }[];
    app: { mic: string; lack: string | null; asks: string };
  }
}

/** Puts a page into a Mac app that only pretends. It writes down every order and never hears anything by itself. */
async function inMacApp(page: Page, { mic = 'yes', lack = null as string | null, asks = 'yes' } = {}): Promise<void> {
  await page.addInitScript((app) => {
    window.orders = [];
    window.app = app;
    const status = () => ({ mic: window.app.mic, lack: window.app.lack, language: 'English (Canada)' });
    const answers: Record<string, () => unknown> = {
      status,
      allow: () => {
        window.app.mic = window.app.asks;
        return status();
      },
      download: () => {
        window.app.lack = null;
        return { problem: null };
      },
      voices: () => ({ voices: [{ id: 'a', name: 'Ana, Canada', isGood: false }, { id: 'b', name: 'Ben, Ireland', isGood: false }], voice: 'a' }),
      begin: () => {
        setTimeout(() => dispatchEvent(new CustomEvent('atlas:voice', { detail: { kind: 'state', state: 'listening' } })));
        return { problem: null };
      },
    };
    const atlasVoice = {
      postMessage: async (order: { do: string }) => {
        window.orders.push(order);
        return answers[order.do]?.() ?? {};
      },
    };
    Object.assign(window, { webkit: { messageHandlers: { atlasVoice } } });
  }, { mic, lack, asks });
}
const orders = (page: Page): Promise<string[]> => page.evaluate(() => window.orders.map((order) => order.do));
const spoken = (page: Page): Promise<string> => page.evaluate(() => window.orders.flatMap((order) => (order.do === 'say' ? order.text : [])).join(' '));
const tell = (page: Page, detail: object): Promise<void> => page.evaluate((detail) => void dispatchEvent(new CustomEvent('atlas:voice', { detail })), detail);
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
const listening = (page: Page) => panel(page).getByRole('status').filter({ hasText: 'Listening' });

test('a browser says why it only takes typing', async ({ page }) => {
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toContainText('Talking out loud works in the Atlas app on a Mac.');
  await expect(page.getByRole('button', { name: 'Talk out loud' })).toBeHidden();
});

test('listens after a click, shows the words, answers out loud and can be interrupted', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked' });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toBeVisible();
  // Opening the conversation asks nobody for a microphone.
  expect(await orders(page)).toEqual([]);

  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  expect(await orders(page)).toEqual(['status', 'allow', 'begin']);
  expect((await page.evaluate(() => window.orders.at(-1)!.hints))!).toContain('Atlas');

  await tell(page, { kind: 'words', text: 'open my' });
  await expect(panel(page)).toContainText('open my');
  await tell(page, { kind: 'turn', text: 'Hey Atlas, open my calendar.' });
  await expect(page).toHaveURL(/\/calendar/);
  await expect.poll(() => spoken(page)).toContain('calendar');
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('rest');

  await tell(page, { kind: 'cut' });
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('hush');

  await tell(page, { kind: 'turn', text: "That's all." });
  await expect(panel(page)).toBeHidden();
  expect(await orders(page)).toContain('end');
});

test('talks at once the next time, and rests when somebody would rather type', async ({ page }) => {
  await inMacApp(page);
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('end');

  await page.keyboard.press('ControlOrMeta+.');
  await expect(listening(page)).toBeVisible();
  await tell(page, { kind: 'ended', why: 'silence' });
  await expect(listening(page)).toBeHidden();
  await expect(panel(page)).toBeVisible();

  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await page.getByRole('button', { name: 'Stop listening' }).click();
  await page.keyboard.press('Escape');
  const before = (await orders(page)).length;
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toBeVisible();
  expect((await orders(page)).length).toBe(before);
});

test('says what is missing, and loads the speech model only after a click', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked', lack: 'model', asks: 'no' });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(panel(page).getByRole('alert')).toContainText("Apple's speech model for English (Canada)");
  expect(await orders(page)).toEqual(['status']);
  await page.getByRole('button', { name: "Load Apple's speech model" }).click();
  await expect(panel(page).getByRole('alert')).toBeHidden();
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('macOS does not let Atlas use the microphone');
  expect(await orders(page)).toEqual(['status', 'download', 'status', 'allow']);
});

test('the settings offer the voices of the Mac, and open no microphone', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked' });
  await page.goto('/settings/talk');
  await expect(page.getByRole('main')).toContainText('Atlas understands English (Canada).');
  await page.getByLabel('The voice of Atlas').selectOption('Ben, Ireland');
  await expect.poll(async () => (await orders(page)).slice(-2)).toEqual(['choose', 'sample']);
  await page.getByRole('button', { name: 'Hear it' }).click();
  expect(await orders(page)).not.toContain('allow');
  expect(await orders(page)).not.toContain('begin');
});
