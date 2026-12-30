import type { Page } from '@playwright/test';
import { addDays, toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());
const month = today.slice(0, 7);
test.use({
  vault: {
    '.atlas/settings.json': '{"version":1,"talk":{"accounts":[{"name":"school","address":"ana@uni.example","at":"gmail"},{"name":"personal","address":"ana@example.com","at":"gmail"}]}}',
    [`Money/Expenses ${month}.md`]: `---\ntype: expenses\n---\n\n- ${today} | Bus | 3.20 CAD | Transport\n`,
  },
});

const type = async (page: Page, words: string): Promise<void> => {
  await page.getByRole('dialog', { name: 'Talk to Atlas' }).getByRole('textbox').fill(words);
  await page.keyboard.press('Enter');
};
const job = async (page: Page, end: object, asked: object[] = []): Promise<void> => {
  await page.route('**/api/talk/job', (route) => {
    asked.push(route.request().postDataJSON() as object);
    return route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'done', answer: 'Here it is.', question: '', page: '', events: [], payments: [], ...end })}\n` });
  });
};
const open = async (page: Page, at = '/today'): Promise<void> => {
  await page.goto(at);
  await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+.');
};

test('an expense is said, asked for and taken back', async ({ page, app }) => {
  await open(page);
  await type(page, 'I spent 12 dollars and 50 cents on lunch');
  await expect.poll(() => app.read(`Money/Expenses ${month}.md`)).toContain(`- ${today} | Lunch | 12.50 CAD | Food`);
  await type(page, 'How much did I spend this month?');
  await expect(page.getByText('You spent CA$15.70 this month. Most of it was food, CA$12.50.')).toBeVisible();
  await type(page, 'undo that');
  await expect.poll(() => app.read(`Money/Expenses ${month}.md`)).not.toContain('Lunch');
});

test('the view adds up money and adds an expense', async ({ page }) => {
  await page.goto('/money');
  const form = page.getByRole('form', { name: 'Add an expense' });
  await form.getByLabel('What for').fill('Textbook');
  await form.getByLabel('Amount').fill('80');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('region', { name: 'What you spent' })).toContainText('CA$83.20');
  await expect(page.getByRole('list', { name: 'Expenses' })).toContainText('Study');
  await page.getByRole('button', { name: 'Remove Textbook' }).click();
  await expect(page.getByRole('region', { name: 'What you spent' })).toContainText('CA$3.20');
});

const exercises = [{ name: 'Bench press', sets: 4, reps: '6-8', rest: 150, note: null }];
const week = (title: string) => ({ title, days: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, name: 'Push', exercises })) });

test('two training plans are saved, followed, asked for and swapped', async ({ page, app }) => {
  const asked: { on?: string; said?: string }[] = [];
  await job(page, { coached: { plans: [week('Upper and lower'), week('Push pull legs')], because: 'It fits four days.', meals: null, facts: {} } }, asked);
  await open(page);
  await type(page, "I'm 19, I weigh 80 kilos. Give me a workout plan and tell me which one is better");
  await expect.poll(() => app.read('Fitness/Upper and lower.md').catch(() => '')).toContain('- Bench press: 4 x 6-8, 150 s rest');
  // Straight to the coach, without asking the small model first.
  expect(asked[0]).toMatchObject({ on: 'coach' });
  expect(await app.read('Fitness/Upper and lower.md')).toContain('status: active');
  expect(await app.read('Fitness/Push pull legs.md')).toContain('status: other');
  expect(await app.read('Fitness/About me.md')).toContain('weight: 80');
  await type(page, "What's my workout today?");
  await expect(page.getByText('Today is Push: Bench press, 4 sets of 6 to 8.')).toBeVisible();
  await type(page, 'use the other plan');
  await expect.poll(() => app.read('Fitness/Push pull legs.md')).toContain('status: active');
  expect(await app.read('Fitness/Upper and lower.md')).toContain('status: other');
  await page.goto('/fitness');
  await expect(page.getByRole('table')).toContainText('Bench press');
  await page.getByRole('button', { name: 'Follow Upper and lower' }).click();
  await expect(page.getByRole('heading', { name: 'Upper and lower' })).toBeVisible();
});

test('a day of meals is saved, and the same comes again', async ({ page, app }) => {
  const foods = [{ what: '3 scrambled eggs', kcal: 260, protein: 19, carbs: 2, fat: 20 }];
  await job(page, { coached: { plans: [], because: '', meals: { day: today, meals: [{ name: 'Breakfast', time: '08:00', foods }], swaps: ['No eggs: yogurt.'] }, facts: { food: 'the caf' } } });
  await open(page);
  await type(page, 'What should I eat to get shredded? We only have a caf.');
  await expect.poll(() => app.read(`Fitness/Meals/Meals ${today}.md`).catch(() => '')).toContain('- 3 scrambled eggs | 260 kcal | 19 g protein | 2 g carbs | 20 g fat');
  await type(page, 'same food tomorrow');
  const next = `Fitness/Meals/Meals ${addDays(today, 1)}.md`;
  await expect.poll(() => app.read(next).catch(() => '')).toContain('3 scrambled eggs');
  expect(await app.read(next)).toContain('- No eggs: yogurt.');
  await page.goto('/fitness');
  await expect(page.getByRole('region', { name: 'Food tomorrow' })).toContainText('260 kcal, 19 g protein');
});

test('a mailbox has to be named, and what was paid is written down once', async ({ page, app }) => {
  const asked: { on?: string; account?: { address: string } }[] = [];
  await page.route('**/api/talk', (route) => (route.request().method() === 'POST' ? route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'text', text: '{"do":"job","on":"mail","hard":false}\n' })}\n{"type":"end"}\n` }) : route.continue()));
  await job(page, { payments: [{ what: 'Bookshop', day: today, amount: 20, currency: 'CAD', every: null }, { what: 'Bus', day: today, amount: 3.2, currency: 'CAD', every: null }, { what: 'Musicbox', day: today, amount: 11.99, currency: 'CAD', every: 'month' }] }, asked);
  await open(page);
  await type(page, 'Go through my email and find what I paid');
  await expect(page.getByText('Which mailbox: school or personal?')).toBeVisible();
  expect(asked).toHaveLength(0);
  await type(page, 'the school one');
  await expect.poll(() => app.read(`Money/Expenses ${month}.md`)).toContain('Bookshop | 20.00 CAD');
  expect(asked[0]).toMatchObject({ on: 'mail', account: { address: 'ana@uni.example' } });
  expect((await app.read(`Money/Expenses ${month}.md`)).match(/Bus/g)).toHaveLength(1);
  await expect(page.getByText(/I wrote down 1 expense, CA\$20 together and 1 subscription\./)).toBeVisible();
  await type(page, 'check my subscriptions');
  await expect(page.getByText(/You have 1 subscription, CA\$11\.99 a month/)).toBeVisible();
});
