import { addDays, fromDay, toDay } from '../../shared/dates.ts';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());
const slow = 'Sales/Defects/Slow answers.md';
const defect = (props: string): string => `---\ntype: defect\n${props}\n---\nWords.\n`;

test.use({
  vault: {
    '.atlas/settings.json': '{"version":1}',
    [slow]: defect('severity: 2 # for now\nstatus: open\ncomponent: Support\nnext step: Ask Ana'),
    'Sales/Defects/Typo.md': defect('severity: 1\nstatus: open\ncomponent: Support'),
    'Sales/Defects/Old.md': defect('severity: 3\nstatus: solved'),
    'Sales/Pipeline.md': `- [ ] Call Ana due:${addDays(today, -20)}\n`,
    'Marketing/Page.md': 'Words\n',
  },
});

const brain = (page: Page) => page.getByRole('application', { name: /^Brain/ });

test('lists the worst first and changes them with the keyboard', async ({ page, app }) => {
  await page.goto('/defects');
  const list = page.getByRole('list', { name: 'Sales, Support' });
  await expect(list.getByRole('link')).toHaveText([/Slow answers.*Ask Ana/, /Typo/]);
  await list.getByRole('link', { name: 'Typo' }).focus();
  await page.keyboard.press('3');
  await expect(list.getByRole('link')).toHaveText([/Typo/, /Slow answers/]);
  await expect(list.getByRole('link', { name: 'Typo' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('f');
  await expect.poll(() => app.read(slow)).toContain('status: fixing');
  expect(await app.read(slow)).toContain('severity: 2 # for now');
  await page.keyboard.press('s');
  await expect(list.getByRole('link')).toHaveCount(1);
  expect(await app.read(slow)).toContain(`solved: ${today}`);
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(list.getByRole('link')).toHaveCount(2);
  expect(await app.read(slow)).not.toContain('solved:');
});

test('one line makes a defect in its area, and the brain turns red there', async ({ page, app }) => {
  await page.goto('/defects');
  await page.getByLabel('What is wrong').fill('Marketing, Front page: nobody finds the price !!!');
  await expect(page.getByText('Serious, in Marketing, Front page')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Marketing, Front page' })).toContainText('nobody finds the price');
  expect(await app.read('Marketing/Defects/nobody finds the price.md')).toContain(`type: defect\nseverity: 3\nstatus: open\ncomponent: Front page\nfound: ${today}\n`);
  await page.getByRole('link', { name: 'Brain', exact: true }).click();
  await expect(brain(page)).toHaveAttribute('data-red', /^\S+ \S+$/);
});

test('the brain says in words what is wrong, leads to it, and can leave it out', async ({ page }) => {
  await page.goto('/');
  const areas = page.getByRole('list', { name: 'Areas' });
  await expect(brain(page)).toHaveAttribute('data-red', /^\S+$/);
  await areas.getByRole('button', { name: 'Sales, 4 notes, 2 defects' }).click();
  await page.getByRole('list', { name: 'Defects in Sales' }).getByRole('link', { name: /Slow answers/ }).click();
  await expect(page).toHaveURL(/\/note\/Sales\/Defects\/Slow%20answers\.md$/);
  await page.goto('/');
  await page.getByRole('button', { name: 'Brain options' }).click();
  await page.getByRole('menuitemradio', { name: 'Show what is wrong in red' }).click();
  await expect(areas.getByRole('button', { name: 'Sales, 4 notes', exact: true })).toBeVisible();
  await expect(brain(page)).not.toHaveAttribute('data-red');
});

test('the brain can show only one kind, until somebody asks for all again', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Brain options' }).click();
  await page.getByRole('menuitemradio', { name: 'Defects', exact: true }).click();
  const all = page.getByRole('button', { name: 'Show all notes again' });
  await expect(all).toHaveText('Only defects');
  await page.keyboard.press('Escape');
  await expect(all).toBeHidden();
});

test('the company counts defects in words and lists them in the area', async ({ page }) => {
  await page.goto('/company');
  await expect(page.getByRole('list', { name: 'Areas' }).getByText('2 defects')).toBeVisible();
  await expect(page.getByRole('application', { name: /^Brain of the company/ })).toHaveAttribute('data-red', /^\S+$/);
  await page.goto('/company/sales');
  await expect(page.getByRole('region', { name: 'Defects' }).getByRole('listitem')).toHaveText([/Slow answers.*Medium/, /Typo.*Small/]);
});

test('Atlas notices something: keep it once, or leave it for good', async ({ page, app }) => {
  const time = fromDay(addDays(today, -40));
  await fs.utimes(nodePath.join(app.dir, 'Marketing/Page.md'), time, time);
  await page.goto('/defects');
  const noticed = page.getByRole('region', { name: 'Atlas noticed' });
  await expect(noticed.getByRole('listitem')).toContainText(['A task in Sales is stuck']);
  await noticed.getByRole('button', { name: 'Keep as a defect: A task in Sales is stuck' }).click();
  await expect(page.getByRole('list', { name: 'Sales', exact: true })).toContainText('A task in Sales is stuck');
  await expect(noticed.getByText('A task in Sales is stuck')).toBeHidden();
  expect(await app.read('Sales/Defects/A task in Sales is stuck.md')).toContain('[[Pipeline');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(noticed.getByText('A task in Sales is stuck')).toBeVisible();
  await noticed.getByRole('button', { name: 'Leave: A task in Sales is stuck' }).click();
  await expect(noticed.getByText('A task in Sales is stuck')).toBeHidden();
  await page.reload();
  await noticed.getByRole('button', { name: 'Show again what I left' }).click();
  await expect(noticed.getByText('A task in Sales is stuck')).toBeVisible();
});

test.describe('without anything wrong', () => {
  test.use({ vault: { '.atlas/settings.json': '{"version":1}', 'Sales/Pipeline.md': 'Words\n' } });

  test('the brain has no red at all', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Sales, 1 note', exact: true })).toBeVisible();
    await expect(brain(page)).not.toHaveAttribute('data-red');
  });
});
