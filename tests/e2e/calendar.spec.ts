import type { Locator, Page } from '@playwright/test';
import { addDays, toDay } from '../../shared/dates.ts';
import { weekdayOf } from '../../shared/repeats.ts';
import { expect, hold, test } from './fixtures.ts';

const today = toDay(new Date());
/** A week with all its days, so that a day can move on by one. */
const monday = addDays(today, 7 + ((8 - weekdayOf(today)) % 7));
const call = 'Daily/Events/Call Ana.md';
const standing = 'Daily/Events/Standing up.md';
const routine = 'Daily/Routines/My day.md';
const daily = `Daily/${today}.md`;

test.use({
  vault: {
    '.atlas/settings.json': '{"version":1}',
    [call]: `---\ntype: event\ndate: ${monday}\nstart: 10:00\nend: 11:00\nplace: Office # the small room\n---\nBring the plan.\n`,
    [standing]: `---\ntype: event\ndate: ${monday}\nstart: 14:00\nend: 14:30\nrepeat: weekly\nmeeting: true\n---\n`,
    'Daily/Events/Lost.md': '---\ntype: event\ndate: 2026-02-30\n---\n',
    [routine]: '---\ntype: routine\n---\n\n## Steps\n\n- 06:30 Get up\n- 07:00-07:30 Walk (2 km)\n- Read (20 pages)\n',
    'Sales/Pipeline.md': `- [ ] Ring Ben due:${monday}\n`,
  },
});

const block = (page: Page, name: RegExp): Locator => page.getByRole('main').getByRole('button', { name });
const week = (page: Page) => page.goto(`/calendar/week/${monday}`);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).last().click();
const column = (page: Page, day: string): Locator => page.locator(`[data-day="${day}"]`);

test('opens from the menu and with Alt 0, and says what everything is', async ({ page }) => {
  await page.goto('/today');
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Calendar' }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await page.goto('/today');
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.keyboard.press('Alt+0');
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(page.getByRole('alert')).toContainText('"Lost" is missing here');
  await week(page);
  await expect(block(page, /^Event: Call Ana, 10:00 to 11:00, Office$/)).toBeVisible();
  await expect(block(page, /^Meeting: Standing up, 14:00 to 14:30, comes again$/)).toBeVisible();
  await expect(block(page, /^Routine: Walk/)).toHaveCount(7);
  await expect(page.getByRole('link', { name: 'Task Ring Ben' })).toBeVisible();
});

test('a click on an empty time adds an event there, and Undo takes it away', async ({ page, app }) => {
  await page.goto(`/calendar/day/${monday}`);
  const day = column(page, monday);
  const { height, width } = (await day.boundingBox())!;
  await day.click({ position: { x: width / 2, y: (height * 16.6) / 24 } });
  const form = page.getByRole('dialog', { name: 'Add an event' });
  await expect(form.getByLabel('Starts')).toHaveValue('16:30');
  await expect(form.getByLabel('Ends')).toHaveValue('17:30');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(form.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await form.getByLabel('Name').fill('Late lunch');
  await form.getByLabel('People').fill('Ana, Ben');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(form).toBeHidden();
  await expect(block(page, /^Event: Late lunch/)).toBeVisible();
  expect(await app.read('Daily/Events/Late lunch.md')).toContain(`type: event\ndate: ${monday}\nstart: 16:30\nend: 17:30\n`);
  await undo(page);
  await expect(block(page, /^Event: Late lunch/)).toHaveCount(0);
});

test('dragging moves an event to another day and time, and its lower edge makes it longer', async ({ page, app }) => {
  const before = await app.read(call);
  await week(page);
  const event = block(page, /^Event: Call Ana/);
  await event.scrollIntoViewIfNeeded();
  const from = (await event.boundingBox())!;
  const hour = (await column(page, monday).boundingBox())!.height / 24;
  const next = (await column(page, addDays(monday, 1)).boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 30);
  await page.mouse.move(next.x + 40, from.y + 10 + hour * 1.5, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => app.read(call)).toBe(before.replace(monday, addDays(monday, 1)).replace('start: 10:00', 'start: 11:30').replace('end: 11:00', 'end: 12:30'));
  // A drag opens nothing.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await undo(page);
  await expect.poll(() => app.read(call)).toBe(before);

  await expect(block(page, /^Event: Call Ana, 10:00 to 11:00/)).toBeVisible();
  const edge = (await block(page, /^Event: Call Ana/).locator('xpath=ancestor::*[@data-thing]').boundingBox())!;
  await page.mouse.move(edge.x + 40, edge.y + edge.height - 3);
  await page.mouse.down();
  await page.mouse.move(edge.x + 40, edge.y + edge.height - 3 + hour / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => app.read(call)).toBe(before.replace('end: 11:00', 'end: 11:30'));
});

test('Escape ends a drag without a change', async ({ page, app }) => {
  const before = await app.read(call);
  await week(page);
  const event = block(page, /^Event: Call Ana/);
  await event.scrollIntoViewIfNeeded();
  const { x, y } = (await event.boundingBox())!;
  await page.mouse.move(x + 40, y + 10);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 90, { steps: 4 });
  await expect(page.getByRole('status').filter({ hasText: 'Call Ana' })).toContainText('11:');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(block(page, /^Event: Call Ana, 10:00 to 11:00/)).toBeVisible();
  expect(await app.read(call)).toBe(before);
});

test('the keyboard moves and lengthens too, and saves once', async ({ page, app }) => {
  const before = await app.read(call);
  await week(page);
  await block(page, /^Event: Call Ana/).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('status').filter({ hasText: 'Call Ana' })).toContainText('10:30 to 11:45');
  // It is in another column now and still has the focus.
  await expect(column(page, addDays(monday, 1)).getByRole('button', { name: /^Event: Call Ana/ })).toBeFocused();
  expect(await app.read(call)).toBe(before);
  await page.keyboard.press('Enter');
  await expect.poll(() => app.read(call)).toBe(before.replace(monday, addDays(monday, 1)).replace('start: 10:00', 'start: 10:30').replace('end: 11:00', 'end: 11:45'));
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await block(page, /^Event: Call Ana/).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await expect(block(page, /^Event: Call Ana, 10:30 to 11:45/)).toBeVisible();
});

test('an event that comes again asks whether one day is meant or every time', async ({ page, app }) => {
  const before = await app.read(standing);
  const later = addDays(monday, 7);
  await page.goto(`/calendar/week/${later}`);
  await block(page, /^Meeting: Standing up/).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const question = page.getByRole('dialog', { name: 'Move "Standing up"' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(block(page, /^Meeting: Standing up, 14:00/)).toBeVisible();
  expect(await app.read(standing)).toBe(before);

  await block(page, /^Meeting: Standing up/).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await question.getByRole('button', { name: /^Only/ }).click();
  await expect(block(page, /^Meeting: Standing up, 14:15 to 14:45$/)).toBeVisible();
  await expect.poll(() => app.read(standing)).toContain(later);
  expect(await app.read(`Daily/Events/Standing up ${later}.md`)).toContain(`date: ${later}\nstart: 14:15\n`);
  await undo(page);
  await expect(block(page, /^Meeting: Standing up, 14:00 to 14:30, comes again$/)).toBeVisible();
  await expect.poll(() => app.read(standing)).toBe(before);

  await block(page, /^Meeting: Standing up/).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await question.getByRole('button', { name: 'Every time' }).click();
  await expect.poll(() => app.read(standing)).toContain(`date: ${addDays(monday, 1)}`);
});

test('the form changes an event, renames its note and deletes it', async ({ page, app }) => {
  await week(page);
  await block(page, /^Event: Call Ana/).click();
  const form = page.getByRole('dialog', { name: 'Change the event' });
  await form.getByLabel('Name').fill('Call Ana and Ben');
  await form.getByLabel('Ends').fill('10:45');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(block(page, /^Event: Call Ana and Ben, 10:00 to 10:45/)).toBeVisible();
  expect(await app.read('Daily/Events/Call Ana and Ben.md')).toContain('end: 10:45\nplace: Office # the small room\n---\nBring the plan.\n');
  await block(page, /^Event: Call Ana and Ben/).click();
  await form.getByRole('button', { name: 'Delete' }).click();
  await expect(block(page, /^Event: Call Ana/)).toHaveCount(0);
  await undo(page);
  await expect(block(page, /^Event: Call Ana and Ben/)).toBeVisible();
});

test('the month leads to a day', async ({ page }) => {
  await page.goto(`/calendar/month/${monday}`);
  await page.getByRole('main').getByRole('listitem').getByRole('link', { name: /3 things/ }).first().click();
  await expect(page).toHaveURL(`/calendar/day/${monday}`);
  await page.getByRole('button', { name: 'Later day' }).click();
  await expect(page).toHaveURL(`/calendar/day/${addDays(monday, 1)}`);
});

test('ticks in Today stand in the note of the day, once, also from two windows', async ({ page, context, app }) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/today'), other.goto('/today')]);
  const box = (one: Page) => one.getByRole('checkbox', { name: 'Walk' });
  await Promise.all([box(page).waitFor(), box(other).waitFor()]);
  // The first answer is late, so the other window writes without knowing.
  const slow = await hold(page, '**/api/notes/**');
  await box(page).click();
  await expect(box(page)).toBeChecked();
  await slow.written;
  await box(other).click();
  slow.release();
  await expect(box(other)).toBeChecked();
  await expect.poll(async () => (await app.read(daily)).match(/Walk/g)).toHaveLength(1);
  expect(await app.read(daily)).toContain('## Routine\n\n- [x] 07:00-07:30 Walk (2 km)\n');

  await page.getByRole('checkbox', { name: 'Get up' }).click();
  await expect.poll(() => app.read(daily)).toContain('- [x] 06:30 Get up');
  await box(page).click();
  await expect.poll(() => app.read(daily)).not.toContain('Walk');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Get up' })).toBeChecked();
  await expect(box(page)).not.toBeChecked();
  // The calendar shows the same.
  await page.goto('/calendar/day');
  await expect(page.getByRole('checkbox', { name: 'Done: Get up' })).toBeChecked();
});

test('days to come cannot be ticked', async ({ page }) => {
  await page.goto(`/calendar/day/${addDays(today, 1)}`);
  await expect(block(page, /^Routine: Walk/)).toBeVisible();
  await expect(page.getByRole('main').getByRole('checkbox')).toHaveCount(0);
});

test.describe('building a routine', () => {
  test('from nothing: a step, its time, the order, a first day in five days', async ({ page, app }) => {
    await app.ctx.notebook.trash(routine);
    await page.goto('/calendar/routine');
    await page.getByRole('button', { name: 'Start a routine' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Mornings');
    await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click();
    await expect(page.getByRole('heading', { name: 'Mornings', level: 1 })).toBeVisible();
    const path = 'Daily/Routines/Mornings.md';
    const add = async (name: string, more: () => Promise<void> = async () => {}): Promise<void> => {
      await page.getByRole('button', { name: 'Add a step' }).click();
      const form = page.getByRole('dialog', { name: 'Add to the routine' });
      await form.getByLabel('Name').fill(name);
      await more();
      await form.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(form).toBeHidden();
    };
    await add('Run outside', async () => {
      await page.getByLabel('Starts').fill('06:10');
      await page.getByLabel('Ends').fill('06:40');
      await page.getByLabel('How much').fill('15 min');
      await page.getByRole('button', { name: 'Weekdays' }).click();
    });
    await add('Stretch');
    await expect.poll(() => app.read(path)).toContain('- 06:10-06:40 Run outside (15 min) on weekdays\n- Stretch\n');
    await page.getByRole('button', { name: 'Move Stretch up' }).click();
    await expect.poll(() => app.read(path)).toContain('- Stretch\n- 06:10-06:40 Run outside');
    await page.getByLabel('Time of Stretch').fill('06:00');
    await page.getByLabel('Time of Stretch').press('Enter');
    await expect.poll(() => app.read(path)).toContain('- 06:00 Stretch\n');

    await page.getByRole('button', { name: 'Copy a day' }).click();
    await page.getByRole('dialog').getByRole('checkbox', { name: 'Saturday' }).check({ force: true });
    await page.getByRole('dialog').getByRole('button', { name: 'Copy' }).click();
    await expect.poll(() => app.read(path)).toContain('Run outside (15 min) on Mon, Tue, Wed, Thu, Fri, Sat\n');

    await page.getByLabel('First day').fill(addDays(today, 5));
    await page.getByLabel('First day').press('Enter');
    await expect(page.getByText('Starts in 5 days')).toBeVisible();
    await page.goto('/today');
    await expect(page.getByRole('link', { name: 'starts in 5 days' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Stretch' })).toHaveCount(0);
  });

  test('says what clashes, and plainly how a step went', async ({ page, app }) => {
    await app.ctx.notebook.create('Daily/Events/Early call.md', `---\ntype: event\ndate: ${addDays(today, 2)}\nstart: 07:15\nend: 08:00\n---\n`);
    for (const [ago, done] of [[3, 'x'], [2, ' '], [1, 'x']] as const) await app.ctx.notebook.create(`Daily/${addDays(today, -ago)}.md`, `## Routine\n\n- [${done}] 07:00-07:30 Walk (2 km)\n`);
    await page.goto('/calendar/routine');
    await expect(page.getByRole('alert')).toContainText('"Walk" at 07:00 clashes with "Early call"');
    await expect(page.getByRole('listitem').filter({ hasText: 'Walk' })).toContainText(/2 of 3 days in the last 4 weeks · 1 day in a row · last missed/);
    await expect(page.getByRole('listitem').filter({ hasText: 'Get up' })).toContainText('Not done yet');
  });
});
