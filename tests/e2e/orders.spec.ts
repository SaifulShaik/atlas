import type { Page } from '@playwright/test';
import { toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

interface DeskOrder {
  do: string;
  at?: number | null;
  lines?: string[];
  aloud?: boolean;
}
declare global {
  interface Window {
    desk: DeskOrder[];
  }
}

const TODAY = toDay(new Date());
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
const asked = (page: Page, what: string): Promise<DeskOrder[]> => page.evaluate((what) => window.desk.filter((order) => order.do === what), what);
const wish = (page: Page): Promise<void> => page.evaluate(() => void dispatchEvent(new CustomEvent('atlas:buddy', { detail: { do: 'orders' } })));
async function type(page: Page, text: string): Promise<void> {
  await panel(page).getByRole('textbox').fill(text);
  await page.keyboard.press('Enter');
}
const lines = (...events: object[]) => ({ contentType: 'application/x-ndjson', body: events.map((event) => `${JSON.stringify(event)}\n`).join('') });

test.use({ vault: { 'Daily/Events/Standup.md': `---\ntype: event\ndate: ${TODAY}\nstart: "11:00"\nend: "12:30"\n---\n` } });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.desk = [];
    const atlasDesk = { postMessage: async (order: DeskOrder) => (window.desk.push(order), { alarms: [], id: 1, level: 40, done: true }) };
    const atlasWindows = { postMessage: async (order: { do: string; name?: string }) => (order.do === 'apps' ? { apps: ['Safari'] } : { isMissing: false, name: order.name ?? null }) };
    const atlasBuddy = { postMessage: async () => ({ mode: 'always' }) };
    Object.assign(window, { webkit: { messageHandlers: { atlasDesk, atlasWindows, atlasBuddy } } });
  });
  await page.clock.install({ time: new Date(`${TODAY}T07:50:00`) });
});

test('Atlas does by itself what it was told to, once, and only when it is time', async ({ page, app }) => {
  const jobs: Record<string, unknown>[] = [];
  await page.route('**/api/talk/job', (route) => {
    jobs.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill(lines({ type: 'done', answer: jobs.length === 1 ? 'Two new lenses came out.' : 'Nothing new.', question: '', page: '', payments: [], events: [] }));
  });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Every day at 8, look for news about telescopes');
  await expect(panel(page).getByRole('log')).toContainText("Okay, every day at 8 am I'll look for news about telescopes, and show you what I find.");
  await expect.poll(async () => (await asked(page, 'nextOrder')).at(-1)?.at).toBe(new Date(`${TODAY}T08:00:00`).getTime());

  // Not before its time, and not into a conversation.
  await wish(page);
  await page.clock.setSystemTime(new Date(`${TODAY}T08:00:01`));
  await wish(page);
  await expect.poll(async () => (await asked(page, 'nextOrder')).at(-1)?.at).toBeGreaterThan(new Date(`${TODAY}T08:00:30`).getTime());
  expect(jobs).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await wish(page);
  await expect.poll(() => asked(page, 'tell')).toEqual([{ do: 'tell', lines: ['Two new lenses came out.'], aloud: false }]);
  expect(jobs).toMatchObject([{ on: 'research', alone: true, hard: false, said: 'look for news about telescopes', soFar: '' }]);
  await expect.poll(() => app.read(`Daily/${TODAY}.md`).catch(() => '')).toMatch(/## Done by Atlas\n\n- 8 am, look for news about telescopes: Two new lenses came out\./);
  const tomorrow = new Date(`${TODAY}T08:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  await expect.poll(async () => (await asked(page, 'nextOrder')).at(-1)?.at).toBe(tomorrow.getTime());

  // It is over for today, also after a restart.
  await wish(page);
  await page.reload();
  await expect.poll(async () => (await asked(page, 'nextOrder')).length).toBeGreaterThan(0);
  expect(jobs).toHaveLength(1);

  // The next one hears what was said the last time.
  await page.clock.setSystemTime(tomorrow.getTime() + 1000);
  await wish(page);
  await expect.poll(() => jobs.length).toBe(2);
  expect(jobs[1]).toMatchObject({ soFar: 'Two new lenses came out.' });
});

test('the day is told out loud without Claude, and everything can be seen and switched off', async ({ page }) => {
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Every morning at 8 tell me my day');
  await expect(panel(page).getByRole('log')).toContainText("Okay, every day at 8 am I'll tell you your day, and say it out loud.");
  await type(page, 'check my school email every weekday at 9');
  await expect(panel(page).getByRole('log')).toContainText('Tell me first which mailboxes you have.');
  await type(page, 'every evening do my workout plan');
  await type(page, 'What do you do on your own?');
  await expect(panel(page).getByRole('log')).toContainText('By myself I do one thing: tell you your day every day at 8 am.');
  await page.keyboard.press('Escape');

  await page.clock.setSystemTime(new Date(`${TODAY}T08:20:00`));
  await wish(page);
  await expect.poll(async () => (await asked(page, 'tell')).length).toBe(1);
  const [told] = await asked(page, 'tell');
  expect(told!.aloud).toBe(true);
  expect(told!.lines).toContain('One event: Standup at 11 am.');
  await expect(page).toHaveURL(/company/);

  await page.goto('/settings/talk');
  await expect(page.getByText('Every day at 8 am')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Say it out loud: tell me my day' }).click();
  await expect(page.getByRole('checkbox', { name: 'Say it out loud: tell me my day' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Do it now: tell me my day' }).click();
  await expect.poll(async () => (await asked(page, 'tell')).at(-1)?.aloud).toBe(false);
  await page.getByRole('button', { name: 'Remove: tell me my day' }).click();
  await expect(page.getByText('Every day at 8 am')).toBeHidden();
  await expect.poll(async () => (await asked(page, 'nextOrder')).at(-1)?.at).toBeNull();
});

test('what Atlas remembers is a list, and can be forgotten', async ({ page, app }) => {
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, "Remember that I'm allergic to nuts");
  await expect(panel(page).getByRole('log')).toContainText("I'll remember that.");
  await type(page, 'remember my bike is blue');
  await type(page, 'What do you know about me?');
  await expect(panel(page).getByRole('log')).toContainText("I remember that you're allergic to nuts and your bike is blue.");
  await type(page, 'forget about my bike');
  await expect(panel(page).getByRole('log')).toContainText('Okay, I forgot that your bike is blue.');
  await page.keyboard.press('Escape');
  await page.goto('/settings/talk');
  await page.getByRole('button', { name: "Forget: I'm allergic to nuts" }).click();
  await expect(page.getByRole('button', { name: /^Forget: / })).toHaveCount(0);
  await expect.poll(() => app.read('Daily/Memory.md')).not.toContain('- ');
});

test('Atlas checks itself, does small sums, and asks Claude for none of it', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/api/talk', (route) => (asked.push(route.request().method()), route.continue()));
  await page.route('**/api/checkup', (route) => route.fulfill({ json: [{ name: 'Claude', state: 'works', text: 'Claude Code is signed in.' }, { name: 'Your notes', state: 'broken', text: 'The disk is full.' }] }));
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Is everything working?');
  await expect(panel(page).getByRole('log')).toContainText('One thing needs you. The disk is full. The rest works.');
  await type(page, "What's 18 percent of 240?");
  await expect(panel(page).getByRole('log')).toContainText("That's 43.2.");
  expect(asked).not.toContain('POST');
  await page.keyboard.press('Escape');
  await page.goto('/settings/talk');
  await page.getByRole('button', { name: 'Check now' }).click();
  const list = page.getByRole('list', { name: 'What works' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Your notes' })).toContainText('Needs you');
  await expect(list.getByRole('listitem').filter({ hasText: 'Sound' })).toContainText('The volume is at 40 percent.');
  await expect(list.getByRole('listitem').filter({ hasText: 'Chrome' })).toContainText('Off');
});
