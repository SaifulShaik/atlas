import { addDays, toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());

test.use({
  vault: {
    'Sales/Harbor Hotels.md': `# Harbor\n\n- [ ] Send the quote due:${today}\n- [ ] Call back due:${addDays(today, -2)}\n- [ ] Some day\n`,
    'Product/Search.md': `- [ ] Fix the search due:${addDays(today, 3)}\n`,
    'Templates/Meeting.md': `- [ ] Not a real task due:${today}\n`,
  },
});

test('ticks a task, takes it back and moves one to another day', async ({ page, app }) => {
  await page.goto('/today');
  await expect(page.getByRole('region', { name: 'Late' })).toContainText('2 days late');
  await expect(page.getByText('Not a real task')).toHaveCount(0);

  const quote = page.getByRole('checkbox', { name: /^Send the quote/ });
  await quote.check();
  await expect.poll(() => app.read('Sales/Harbor Hotels.md')).toContain(`- [x] Send the quote due:${today} done:${today}`);
  await expect(page.getByRole('button', { name: /^Done today/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read('Sales/Harbor Hotels.md')).toContain(`- [ ] Send the quote due:${today}\n`);

  await page.getByRole('checkbox', { name: /^Call back/ }).focus();
  await page.keyboard.press('d');
  await page.getByRole('menuitemradio', { name: 'Tomorrow' }).click();
  await expect.poll(() => app.read('Sales/Harbor Hotels.md')).toContain(`- [ ] Call back due:${addDays(today, 1)}`);
  await expect(page.getByRole('region', { name: 'Late' })).toHaveCount(0);
});

test('moves through tasks with the keyboard', async ({ page, app }) => {
  await page.goto('/today');
  await page.getByRole('checkbox', { name: /^Call back/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('checkbox', { name: /^Send the quote/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect.poll(() => app.read('Product/Search.md')).toContain('- [x] Fix the search');
  // The ticked row leaves, and the one before it takes the focus.
  await expect(page.getByRole('checkbox', { name: /^Fix the search/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Send the quote/ })).toBeFocused();
  // Nobody writes in a checkbox, so shortcuts work there.
  await page.keyboard.press('Alt+Digit4');
  await expect(page).toHaveURL(/\/tidy$/);
});

test('turns to the next day at midnight', async ({ page }) => {
  await page.clock.install({ time: new Date(`${today}T23:58:30`) });
  await page.goto('/today');
  const row = page.getByRole('checkbox', { name: /^Send the quote/ });
  await expect(row).toHaveAccessibleName(/today$/);
  await page.clock.runFor(150_000);
  await expect(row).toHaveAccessibleName(/1 day late$/);
});

test('adds a task with a day, to today or to a chosen note', async ({ page, app }) => {
  await page.goto('/today');
  const field = page.getByLabel('Add a task');
  await field.fill('send invoice to Ana tomorrow');
  await expect(page.getByText("Due tomorrow, in today's note")).toBeVisible();
  await field.press('Enter');
  await expect.poll(() => app.read(`Daily/${today}.md`).catch(() => '')).toContain(`- [ ] send invoice to Ana due:${addDays(today, 1)}`);
  await expect(field).toHaveValue('');

  await field.fill('write the text [[sear');
  await field.press('Enter');
  await field.press('Enter');
  await expect.poll(() => app.read('Product/Search.md')).toContain('- [ ] write the text\n');
});

test('ends the weekly review in a note with tasks', async ({ page, app }) => {
  await page.goto('/today/review');
  await expect(page.getByText('1 task from earlier days')).toBeVisible();
  await page.getByLabel('Thing 1').fill('Finish the search');
  await page.getByRole('button', { name: 'Save the review' }).click();
  await expect(page).toHaveURL(/Weekly%20review/);
  expect(await app.read(`Daily/${today} Weekly review.md`)).toMatch(/- \[ \] Finish the search priority:high due:\d{4}-\d\d-\d\d/);
});

test('taking back the first task of a day leaves no empty note behind', async ({ page, app }) => {
  await page.goto('/today');
  await page.getByRole('button', { name: 'Capture a thought' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('- [ ] Ring the printer');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => app.ctx.notebook.has(`Daily/${today}.md`)).toBe(true);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.ctx.notebook.has(`Daily/${today}.md`)).toBe(false);
});
