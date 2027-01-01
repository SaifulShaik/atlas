import type { Page } from '@playwright/test';
import { addDays, toDay } from '../../shared/dates.ts';
import { FULL_DAYS } from '../../shared/training.ts';
import { weekdayOf } from '../../shared/repeats.ts';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { expect, test } from './fixtures.ts';

const TODAY = toDay(new Date());
const VAULT = {
  'Daily/Events/Standup.md': `---\ntype: event\ndate: ${TODAY}\nstart: "11:00"\nend: "12:30"\n---\n`,
  'Daily/Routines/Mine.md': '---\ntype: routine\n---\n\n## Steps\n\n- 07:00-07:30 Run outside\n- 22:30 Read\n',
  'Fitness/Plan.md': `---\ntype: training\nstatus: active\n---\n\n## ${FULL_DAYS[weekdayOf(TODAY)]}: Lower body\n\n- Squat: 4 x 6-8\n- Lunge: 3 x 10\n`,
  'Fitness/Food.md': `---\ntype: meals\nday: ${TODAY}\n---\n\n## Lunch (12:30)\n\n- Rice bowl | 700 kcal | 40 g protein | 90 g carbs | 18 g fat\n`,
  'Projects/Site.md': `- [ ] Send the invoice due:${addDays(TODAY, -3)}\n`,
};

let claude: FakeClaude;
test.beforeEach(async ({ page }) => {
  claude = await fakeClaude({});
  await page.clock.setFixedTime(new Date(`${TODAY}T10:12:00`));
});
test.afterEach(() => claude.remove());
test.use({ vault: VAULT });

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const lit = (page: Page) => page.locator('section[data-is-lit]');
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });

test('the day at a glance shows what the notes say, and steps can be ticked', async ({ page, app }) => {
  await page.goto('/start');
  await expect(page.getByRole('heading', { name: 'Good morning' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^It is 10:12\. 3 things with a time today/ })).toBeVisible();
  await expect(card(page, 'Coming up')).toContainText('11:00Standup');
  await expect(card(page, 'Training')).toContainText('Lower body');
  await expect(card(page, 'Food')).toContainText('700 kcal');
  await expect(card(page, 'Tasks')).toContainText('1 late');
  await card(page, 'Routine').getByRole('checkbox', { name: 'Run outside' }).check();
  await expect(card(page, 'Routine')).toContainText('1 of 2');
  await expect.poll(() => app.read(`Daily/${TODAY}.md`).catch(() => '')).toMatch(/- \[x\] .*Run outside/);
});

test('"Start my day" goes through the day, lights each part, and needs no Claude', async ({ page }) => {
  await page.clock.resume();
  await page.goto('/start');
  await page.getByRole('button', { name: 'Start my day' }).click();
  for (const name of ['Coming up', 'Training', 'Food', 'Routine', 'Tasks']) await expect(lit(page), name).toHaveAccessibleName(name, { timeout: 12_000 });
  await expect(lit(page)).toHaveCount(0, { timeout: 12_000 });
  // It is an overlay on the day, and closing it brings everything back.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start my day' })).toBeVisible();
  expect(await claude.calls()).toEqual([]);
});

test('from anywhere, "Start my day" opens the view, and a question lights its part', async ({ page }) => {
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  const words = panel(page).getByRole('textbox');
  await words.fill('Start my day');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/start$/);
  await words.fill('Can I skip the gym?');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('log')).toContainText('You can ask. It is Lower body today.');
  await expect(lit(page)).toHaveAccessibleName('Training');
  const log = panel(page).getByRole('log');
  for (const [question, answer] of [['Am I free at 12?', 'No, Standup at 11 am is on then.'], ['Am I free at 3?', 'Yes, you are free at 3 pm.'], ['Am I free today?', 'Not all the time. Today you have Standup at 11 am.'], ['Am I free tomorrow?', 'Yes, nothing is in your calendar tomorrow.']] as const) {
    await words.fill(question);
    await page.keyboard.press('Enter');
    await expect(log).toContainText(answer);
  }
  expect(await claude.calls()).toEqual([]);
});

test.describe('an empty day', () => {
  test.use({ vault: { 'Note.md': 'Hello.\n' } });
  test('says how to fill it', async ({ page }) => {
    await page.goto('/start');
    await expect(page.getByText('Your day is empty.')).toBeVisible();
  });
});

test.describe('a day with something outside', () => {
  // Nothing else is on, so that the news comes soon.
  test.use({ vault: { 'Daily/Events/Standup.md': VAULT['Daily/Events/Standup.md'] } });

  test('weather and news are part of the day once they are wanted, and stay out of it before', async ({ page }) => {
    let asked = 0;
    const weather = { city: 'Lisbon', unit: 'C', now: { degrees: 12.3, feels: 12, code: 61, wind: 5 }, days: [0, 1, 2].map((more) => ({ day: addDays(TODAY, more), code: 61, high: 14, low: 8, wet: 80 })) };
    const news = [{ title: 'A museum opens by the river', link: 'https://example.com/a', from: 'CBC' }];
    await page.route('**/api/outside', (route) => (asked++, route.fulfill({ json: { weather, news } })));
    await page.route('**/api/outside/city', (route) => route.fulfill({ json: { city: { name: 'Lisbon', country: 'PT', lat: 38.72, lon: -9.13 } } }));
    await page.route('**/api/outside/weather', (route) => route.fulfill({ json: { found: true, weather } }));
    await page.clock.resume();
    await page.goto('/start');
    await expect(card(page, 'Coming up')).toBeVisible();
    await expect(card(page, 'Weather')).toBeHidden();
    expect(asked).toBe(0);

    await page.goto('/settings/talk');
    await page.getByRole('textbox', { name: 'Your city' }).fill('Lisbon');
    await page.getByRole('button', { name: 'Use this city' }).click();
    await expect(page.getByRole('button', { name: 'Remove Lisbon' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'CBC' }).click();
    await expect(page.getByRole('checkbox', { name: 'CBC' })).toBeChecked();

    await page.goto('/start');
    await expect(card(page, 'Weather')).toContainText('12°, rainy');
    await expect(card(page, 'News').getByRole('link', { name: 'A museum opens by the river' })).toHaveAttribute('href', 'https://example.com/a');
    await page.getByRole('button', { name: 'Start my day' }).click();
    await expect(lit(page)).toHaveAccessibleName('Weather', { timeout: 12_000 });
    await expect(panel(page).getByText('so take an umbrella')).toBeVisible();
    await expect(lit(page)).toHaveAccessibleName('News', { timeout: 12_000 });
  });
});
