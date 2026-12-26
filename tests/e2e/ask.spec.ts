import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { addDays, toDay } from '../../shared/dates.ts';
import { nextMonday } from '../../shared/plans.ts';
import { expect, test } from './fixtures.ts';

const VAULT = {
  'Marketing/Marketing.md': '# Marketing\n\n## Who is it for?\n\n## What do we say?\n\nIt saves an afternoon a week.\n',
  'Marketing/Voice.md': '## How do we sound?\n',
  'Marketing/Ideas.md': 'A guest talk at the fair.\n',
  'Sales/Pipeline.md': '- Who is next?\n',
};
const START = nextMonday(toDay(new Date()));

let claude: FakeClaude;
test.beforeEach(async () => {
  claude = await fakeClaude({});
});
test.afterEach(() => claude.remove());
test.use({ vault: VAULT });

const PLAN = {
  goal: 'Ten bakers know us.',
  audience: 'Small bakeries.',
  stages: [{ stage: 'notice', ideas: [{ text: 'A guest talk', from: ['Marketing/Ideas.md'] }] }],
  schedule: [{ day: START, task: 'Write to the fair', minutes: 60, stage: 'notice', carries: 0 }],
  numbers: [],
  missing: ['When is the fair?'],
};

test('plans a week from an area, and its tasks get days', async ({ page, app }) => {
  await claude.play({ kind: 'draft', answer: PLAN });
  await page.goto('/ask/week/marketing');
  await expect(page.getByLabel('First day')).toHaveValue(START);
  await expect(page.getByLabel('What Claude reads', { exact: true }).locator('option:checked')).toHaveText('Only Marketing');
  await page.getByLabel('Hours a week for marketing').fill('3');
  await page.getByRole('button', { name: 'Plan the week' }).click();

  await expect(page.getByRole('heading', { name: 'Get noticed' })).toBeVisible();
  await expect(page.getByText('When is the fair?')).toBeVisible();
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect.poll(() => [...app.ctx.notebook.list()].flatMap(({ tasks }) => tasks.map(({ due }) => due))).toEqual([START]);
  expect((await claude.calls())[0]!.prompt).toContain('There are 3 hours a week');
});

test('takes along what the last plan left', async ({ page, app }) => {
  const now = toDay(new Date());
  await app.ctx.notebook.create('Marketing/Plans/Old.md', `---\ntype: marketing-plan\nfrom: ${addDays(now, -7)}\nto: ${addDays(now, -1)}\n---\n- [ ] Call the fair due:${addDays(now, -2)}\n`);
  await claude.play({ kind: 'draft', answer: { ...PLAN, schedule: [{ ...PLAN.schedule[0], carries: 1 }] } });
  await page.goto('/ask/week');
  await expect(page.getByLabel('Take along what the last plan left: 1 open task')).toBeChecked();
  await page.getByRole('button', { name: 'Plan the week' }).click();
  await expect(page.getByText('1 open task of the last plan goes on in this one.')).toBeVisible();
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect.poll(() => app.read('Marketing/Plans/Old.md')).toContain('- [>] Call the fair');
});

test('fills in all open notes of an area, one draft each', async ({ page, app }) => {
  await claude.play({ kind: 'draft', answer: { answers: [{ part: 1, answer: 'Bakers.', from: ['Marketing/Ideas.md'] }] } });
  await page.goto('/ask/fill/marketing');
  await expect(page.getByText('Who is it for?')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Fill in Pipeline' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fill in', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Choose all of Marketing' }).click();
  await page.getByRole('button', { name: 'Fill in 2 notes' }).click();

  await expect(page.getByText('1 more after this')).toBeVisible();
  // The message about the first one must not lie on the button for the second one.
  await page.getByRole('button', { name: 'Apply the changes' }).click({ timeout: 3000 });
  await expect(page.getByText('1 more after this')).toBeHidden();
  await page.getByRole('button', { name: 'Apply the changes' }).click({ timeout: 3000 });
  await expect.poll(() => app.read('Marketing/Marketing.md')).toBe(VAULT['Marketing/Marketing.md'].replace('for?\n', 'for?\n\nBakers. (from [[Ideas]])\n'));
  await expect.poll(() => app.read('Marketing/Voice.md')).toContain('Bakers.');
});

test('answers a question from chosen notes, and the answer can be kept', async ({ page, app }) => {
  await claude.play({ kind: 'draft', answer: { title: 'Where to talk', answer: 'At the fair.', from: ['Marketing/Ideas.md'], missing: [] } });
  await page.goto('/ask');
  const ask = page.getByRole('button', { name: 'Ask', exact: true });
  await expect(ask).toBeDisabled();
  await page.getByLabel('What do you want to know?').fill('Where should we talk?');
  await page.getByLabel('What Claude reads', { exact: true }).selectOption('notes');
  await expect(ask).toBeDisabled();
  await page.getByRole('button', { name: 'Choose a note' }).click();
  await page.getByRole('combobox', { name: 'Find a note' }).fill('Ideas');
  await page.keyboard.press('Enter');
  await ask.click();
  await expect(page.getByText('At the fair.')).toBeVisible();
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect.poll(() => app.ctx.notebook.has('Inbox/Where to talk.md')).toBe(true);
  expect((await claude.calls())[0]!.prompt).not.toContain('Who is next?');
});

test('says why it cannot work without Claude Code', async ({ page }) => {
  await claude.play({ kind: 'draft', signedOut: true });
  await page.goto('/ask');
  await page.getByLabel('What do you want to know?').fill('Anything');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
});

test.describe('in a personal workspace', () => {
  test.use({ listed: true });
  test('there is no marketing', async ({ page, app }) => {
    const folder = nodePath.join(app.aside, 'Private');
    await fs.mkdir(nodePath.join(folder, 'Health'), { recursive: true });
    await fs.writeFile(nodePath.join(folder, 'Health/Doctor.md'), 'Blood test\n');
    const { id } = await app.workspaces.add({ name: 'Ada', kind: 'personal', folder });
    await app.workspaces.switchTo(id, app.workspaces.ctx);
    await page.goto('/ask/week');
    await expect(page.getByRole('radio', { name: 'Ask a question' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Plan a week' })).toHaveCount(0);
  });
});
