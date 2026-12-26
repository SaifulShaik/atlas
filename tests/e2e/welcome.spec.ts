import * as fs from 'node:fs/promises';
import { expect, test } from './fixtures.ts';

test.use({ vault: 'empty' });

test('sets up a workspace with the chosen areas and opens the first note', async ({ page, app }) => {
  await page.goto('/');
  await expect(page.getByText(/^47 notes in 12 folders, saved in /)).toBeVisible();
  await page.getByLabel('Company name').fill('Kitewright');
  await page.getByRole('checkbox', { name: 'Use Engineering' }).uncheck();
  const people = page.getByRole('textbox', { name: 'Name of the area People' });
  await people.fill('Team');
  await people.press('Enter');

  // The folders beside the form follow every choice.
  const preview = page.getByRole('complementary', { name: 'What will be created' });
  await expect(preview.getByRole('heading', { name: 'Kitewright' })).toBeVisible();
  await expect(preview.getByText('Team')).toBeVisible();
  await expect(preview.getByText('Engineering')).toBeHidden();
  await expect(page.getByText(/^44 notes in 11 folders/)).toBeVisible();

  await page.getByRole('button', { name: 'Set up my workspace' }).click();
  await expect(page).toHaveURL(/\/note\/Start%20here\.md$/);
  await expect(page).toHaveTitle('Start here · Kitewright');
  expect(await app.read('Team/Team.md')).toContain('[[Who decides what]]');
  expect(await app.read('Start here.md')).not.toContain('Engineering');

  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
});

test('explains names it cannot use and works with the keyboard', async ({ page, app }) => {
  await page.goto('/');
  await expect(page.getByLabel('Company name')).toBeFocused();
  // Shortcuts belong to the app behind this screen, which is not open yet.
  await page.getByRole('switch', { name: 'Add the starter notes' }).press('Alt+n');
  await page.getByLabel('Company name').focus();
  const sales = page.getByRole('textbox', { name: 'Name of the area Sales' });
  await sales.fill('strategy');
  await expect(page.getByText('Two areas are called "strategy".', { exact: true })).toBeVisible();
  await page.getByLabel('Company name').press('Enter');
  await expect(page.getByRole('textbox', { name: 'Name of the area Strategy' })).toBeFocused();
  await sales.press('Escape');
  await expect(sales).toHaveValue('Sales');

  const boxes = page.getByRole('group', { name: 'Areas' }).getByRole('checkbox');
  for (const box of await boxes.all()) await box.uncheck();
  await expect(page.getByText('Keep at least one area.')).toBeVisible();
  await page.getByRole('button', { name: 'Set up my workspace' }).press('Enter');
  await expect(boxes.first()).toBeFocused();
  await page.keyboard.press('Space');

  await page.getByRole('switch', { name: 'Add the starter notes' }).press('Space');
  await expect(page.getByText(/^5 folders, saved in /)).toBeVisible();
  await page.getByRole('button', { name: 'Set up my workspace' }).press('Enter');
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
  expect((await fs.readdir(app.dir)).filter((name) => !name.startsWith('.')).sort()).toEqual(['Daily', 'Files', 'Inbox', 'Strategy', 'Templates']);
});

test('steps aside when notes turn up in the folder', async ({ page, app }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Set up my workspace' })).toBeVisible();
  await fs.writeFile(`${app.dir}/My idea.md`, 'Kites that fold');
  await page.getByRole('button', { name: 'Open the workspace' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
  expect(await app.read('My idea.md')).toBe('Kites that fold');
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'I already have notes' }).click();
  await expect(page.getByText('npm start -- ~/path/to/your/notes')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
