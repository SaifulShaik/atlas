import type { Page } from '@playwright/test';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { expect, test } from './fixtures.ts';

let claude: FakeClaude;
test.beforeEach(async ({ page }) => {
  claude = await fakeClaude({});
  // A Mac app that only pretends.
  await page.addInitScript(() => {
    const status = { access: 'unasked', phone: null as string | null, isNear: false, seen: null, reach: 'room', name: '', staysAwake: true };
    const home = { orders: [] as Record<string, unknown>[], greeting: null as string | null };
    const atlasHome = {
      postMessage: async (order: Record<string, unknown>) => {
        home.orders.push(order);
        if (order.do === 'phones') return { phones: [{ id: 'a', name: 'My iPhone', signal: -40 }], problem: null };
        if (order.do === 'greeting') {
          const text = home.greeting;
          home.greeting = null;
          return { text };
        }
        if (order.do === 'choose') Object.assign(status, { phone: order.name, access: 'yes', isNear: !!order.id });
        if (order.do === 'call') status.name = String(order.name);
        return { ...status };
      },
    };
    Object.assign(window, { home, webkit: { messageHandlers: { atlasHome } } });
  });
});
test.afterEach(() => claude.remove());

const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
const say = async (page: Page, words: string): Promise<void> => {
  await panel(page).getByRole('textbox').fill(words);
  await page.keyboard.press('Enter');
};
const orders = (page: Page) => page.evaluate(() => (window as unknown as { home: { orders: Record<string, unknown>[] } }).home.orders);
const arrive = (page: Page, text: string) =>
  page.evaluate((greeting) => {
    (window as unknown as { home: { greeting: string } }).home.greeting = greeting;
    dispatchEvent(new Event('atlas:home'));
  }, text);

test('whoever comes home is greeted, and Claude hears what was asked', async ({ page }) => {
  await claude.play({ kind: 'draft', talk: [{ when: 'five', say: 'Nice. How did it feel?' }] });
  await page.goto('/company');
  await expect(page.getByRole('button', { name: 'Talk to Atlas' })).toBeVisible();
  await arrive(page, 'Hey Ana, how was your run?');
  await expect(panel(page).getByRole('log')).toContainText('Hey Ana, how was your run?');
  await say(page, 'It was good, five kilometres.');
  await expect(panel(page).getByRole('log')).toContainText('Nice. How did it feel?');
  expect((await claude.calls())[0]!.prompt).toContain('Hey Ana, how was your run?');
});

test('going out and coming back works without a phone and without Claude', async ({ page }) => {
  await page.goto('/company');
  await page.getByRole('button', { name: 'Talk to Atlas' }).click();
  await say(page, 'Call me Ana');
  await expect(panel(page).getByRole('log')).toContainText('Alright, Ana.');
  await say(page, "I'm going out for a run");
  await expect(panel(page).getByRole('log')).toContainText("Have a good run. Tell me when you're back.");
  expect(await orders(page)).toContainEqual({ do: 'outing', question: 'How was your run?' });
  await say(page, "I'm back");
  await expect(panel(page).getByRole('log')).toContainText('Hey Ana, how was your run?');
  expect(await claude.calls()).toEqual([]);
});

test('a phone is chosen in the settings, and only a click looks for one', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Talk' }).or(page.getByRole('tab', { name: 'Talk' })).or(page.getByRole('button', { name: 'Talk', exact: true })).first().click();
  await expect(page.getByRole('heading', { name: 'When you come home' })).toBeVisible();
  expect((await orders(page)).map((order) => order.do)).not.toContain('phones');
  await page.getByRole('button', { name: 'Find my phone' }).click();
  await page.getByRole('button', { name: 'My iPhone' }).click();
  await expect(page.getByText('Greets you with My iPhone. It is near right now.')).toBeVisible();
  await page.getByRole('button', { name: 'Stop greeting me' }).click();
  await expect(page.getByRole('button', { name: 'Find my phone' })).toBeVisible();
});
