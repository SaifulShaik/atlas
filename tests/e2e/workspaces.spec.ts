import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Page } from '@playwright/test';
import { DRAFT, fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { expect, test } from './fixtures.ts';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';

test.use({ listed: true, vault: { 'Sales/Pipeline.md': 'Harbor Hotels\n', 'Sales/Offers.md': 'Two offers\n', '.atlas/settings.json': '{"name":"Kitewright"}' } });

/** A personal workspace with one note, already on the list. */
async function addPrivate(app: { aside: string; workspaces: { add: (input: object) => Promise<{ id: string }> } }): Promise<string> {
  const folder = nodePath.join(app.aside, 'Private');
  await fs.mkdir(nodePath.join(folder, 'Health'), { recursive: true });
  await fs.writeFile(nodePath.join(folder, 'Health/Doctor.md'), 'Blood test\n');
  return (await app.workspaces.add({ name: 'Ada', kind: 'personal', folder })).id;
}

const menu = (page: Page, name: string) => page.getByRole('button', { name });
async function switchTo(page: Page, from: string, to: string): Promise<void> {
  await menu(page, from).click();
  await page.getByRole('menuitemradio', { name: to }).click();
}
const editor = (page: Page) => page.locator('.cm-content');

test('adds a personal workspace and sets it up for a private life', async ({ page, app }) => {
  await page.goto('/');
  await expect(menu(page, 'Kitewright Business')).toBeVisible();
  await menu(page, 'Kitewright').click();
  await page.getByRole('menuitem', { name: 'Add a workspace' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a workspace' });
  await expect(dialog.getByRole('radio', { name: 'Personal' })).toBeChecked();
  await dialog.getByLabel('Name').fill('Ada at home');
  await expect(dialog.getByLabel('Folder')).toHaveValue('~/Atlas Ada at home');
  // Refused with a reason, and nothing typed is lost.
  await dialog.getByLabel('Folder').fill(nodePath.join(app.dir, 'Sales'));
  await dialog.getByRole('button', { name: 'Add and open' }).click();
  await expect(dialog.getByRole('alert')).toContainText('inside "Kitewright"');
  const folder = nodePath.join(app.aside, 'Atlas Ada');
  await dialog.getByLabel('Folder').fill(folder);
  await dialog.getByRole('button', { name: 'Add and open' }).click();

  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Ada at home');
  await expect(page.getByLabel('Name of the area Health')).toBeVisible();
  await expect(page.getByLabel('Name of the area Sales')).toHaveCount(0);
  await page.getByRole('button', { name: 'Set up my workspace' }).click();
  await expect(menu(page, 'Ada at home Personal')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Areas', exact: true })).toBeVisible();
  expect((await fs.readdir(folder)).sort()).toEqual(expect.arrayContaining(['Health', 'Money', 'Start here.md']));
  expect((await fs.readdir(app.dir)).sort()).toEqual(['.atlas', 'Sales']);

  await page.keyboard.press(`${KEY}+j`);
  await expect(page.getByText('Saves to Ada at home, your personal workspace.')).toBeVisible();
});

test('subscriptions and defects belong to one workspace, in words that fit it', async ({ page, app }) => {
  await fs.writeFile(nodePath.join(app.dir, 'Sales/Server.md'), '---\ntype: subscription\nprice: 5\ncurrency: EUR\n---\n');
  await fs.writeFile(nodePath.join(app.dir, 'Sales/Slow.md'), '---\ntype: defect\nseverity: 3\n---\n');
  await addPrivate(app);
  const folder = nodePath.join(app.aside, 'Private');
  await fs.mkdir(nodePath.join(folder, 'Money'));
  await fs.writeFile(nodePath.join(folder, 'Money/Saving.md'), 'For a boat\n');
  await page.goto('/defects');
  await expect(page.getByRole('list', { name: 'Sales', exact: true })).toContainText('Slow');
  await switchTo(page, 'Kitewright', 'Ada');
  await expect(menu(page, 'Ada Personal')).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('link', { name: 'Things to fix' }).click();
  await page.getByLabel('What is wrong').fill('Health: my back hurts !!');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Health', exact: true })).toContainText('my back hurts');
  await expect(page.getByText('Slow')).toHaveCount(0);
  await page.getByRole('link', { name: 'Subscriptions' }).click();
  await expect(page.getByText('Server')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add a subscription' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill('Swimming pool');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('link', { name: /Swimming pool/ })).toBeVisible();
  expect(await fs.readdir(nodePath.join(folder, 'Money/Subscriptions'))).toEqual(['Swimming pool.md']);
  expect(await fs.readdir(nodePath.join(folder, 'Health/Defects'))).toEqual(['my back hurts.md']);
});

test('offers the way back from the set-up of a new one', async ({ page, app }) => {
  await app.workspaces.add({ name: 'Ada', kind: 'personal', folder: nodePath.join(app.aside, 'Empty') });
  await page.goto('/');
  await switchTo(page, 'Kitewright', 'Ada');
  await page.getByRole('button', { name: 'Back to Kitewright' }).click();
  await expect(menu(page, 'Kitewright Business')).toBeVisible();
});

test('saves what was typed before it switches', async ({ page, app }) => {
  await addPrivate(app);
  await page.goto('/note/Sales/Pipeline.md');
  await editor(page).click();
  await page.keyboard.press(`${KEY}+End`);
  await page.keyboard.type('Said yes');
  await switchTo(page, 'Kitewright', 'Ada');
  await expect(menu(page, 'Ada Personal')).toBeVisible();
  await expect(page.getByText('Ada is open now. It is personal.')).toBeVisible();
  expect(await app.read('Sales/Pipeline.md')).toContain('Said yes');
  expect(await fs.readdir(nodePath.join(app.aside, 'Private'))).not.toContain('Sales');
});

test('asks when a note cannot be saved, and keeps its text for later', async ({ page, app }) => {
  await addPrivate(app);
  await page.goto('/note/Sales/Pipeline.md');
  await editor(page).click();
  await page.route('**/api/notes/**', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await page.keyboard.press(`${KEY}+End`);
  await page.keyboard.type('Not on disk');
  await switchTo(page, 'Kitewright', 'Ada');
  const ask = page.getByRole('dialog', { name: 'A note could not be saved' });
  await ask.getByRole('button', { name: 'Stay' }).click();
  await expect(menu(page, 'Kitewright')).toBeVisible();
  await switchTo(page, 'Kitewright', 'Ada');
  await ask.getByRole('button', { name: 'Switch anyway' }).click();
  await expect(menu(page, 'Ada Personal')).toBeVisible();
  await page.unroute('**/api/notes/**');

  await switchTo(page, 'Ada', 'Kitewright');
  await expect(menu(page, 'Kitewright Business')).toBeVisible();
  await page.goto('/note/Sales/Pipeline.md');
  await expect(editor(page)).toContainText('Not on disk');
});

test('keeps tabs and the way back apart', async ({ page, app }) => {
  await addPrivate(app);
  await page.goto('/note/Sales/Pipeline.md');
  await expect(page.getByRole('tab', { name: 'Pipeline' })).toBeVisible();
  await page.goto('/company');
  await switchTo(page, 'Kitewright', 'Ada');
  await expect(menu(page, 'Ada Personal')).toBeVisible();
  await page.goto('/note/Health/Doctor.md');
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'Doctor' })).toBeVisible();
  // The note of the business is still in the history, but not in this workspace.
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Pipeline')).toHaveCount(0);

  await switchTo(page, 'Ada', 'Kitewright');
  await expect(menu(page, 'Kitewright Business')).toBeVisible();
  await page.goto('/note/Sales/Offers.md');
  await expect(page.getByRole('tab', { name: 'Doctor' })).toHaveCount(0);
});

test('a second window follows, and one that holds words stays until you have copied them', async ({ page, app, context }) => {
  await addPrivate(app);
  await page.goto('/');
  const second = await context.newPage();
  await second.goto('/note/Sales/Pipeline.md');
  await expect(editor(second)).toContainText('Harbor Hotels');
  const third = await context.newPage();
  await third.goto('/');
  await third.keyboard.press(`${KEY}+j`);
  await third.getByLabel('Your thought').fill('Call Harbor Hotels');

  await page.bringToFront();
  await switchTo(page, 'Kitewright', 'Ada');
  await expect(menu(page, 'Ada Personal')).toBeVisible();
  await expect(menu(second, 'Ada Personal')).toBeVisible();
  await expect(second).toHaveURL(/\/$/);

  await expect(third.getByText('Another workspace is open now').first()).toBeVisible();
  await expect(third.getByLabel('Your thought')).toHaveValue('Call Harbor Hotels');
  await third.getByRole('button', { name: 'Save' }).click();
  await expect(third.getByRole('alert')).toContainText('Nothing was changed');
  expect(await fs.readdir(nodePath.join(app.aside, 'Private'))).toEqual(expect.not.arrayContaining(['Inbox']));
  await third.reload();
  await expect(menu(third, 'Ada Personal')).toBeVisible();
  // The thought waits in the workspace it was meant for.
  await third.keyboard.press(`${KEY}+j`);
  await expect(third.getByLabel('Your thought')).toHaveValue('');
});

test.describe('with a skill at work', () => {
  let claude: FakeClaude;
  test.beforeAll(async () => void (claude = await fakeClaude()));
  test.afterAll(() => claude.remove());

  test('asks to stop it or to stay', async ({ page, app }) => {
    await claude.play({ kind: 'hang', answer: DRAFT });
    await addPrivate(app);
    await page.goto('/');
    await expect(menu(page, 'Kitewright')).toBeVisible();
    const run = await app.ctx.runs.start({ skillId: 'price-check', instruction: 'Compare', mode: 'new' });
    await switchTo(page, 'Kitewright', 'Ada');
    const ask = page.getByRole('dialog', { name: 'A skill is still working' });
    await ask.getByRole('button', { name: 'Stay' }).click();
    expect(app.ctx.runs.active()).toHaveLength(1);
    await switchTo(page, 'Kitewright', 'Ada');
    await ask.getByRole('button', { name: 'Stop it and switch' }).click();
    await expect(menu(page, 'Ada Personal')).toBeVisible();
    expect(app.ctx.runs.list().find(({ id }) => id === run.id)?.status).toBe('stopped');
  });
});

test('renames and takes off the list in the settings, and the palette switches', async ({ page, app }) => {
  await addPrivate(app);
  await page.goto('/settings');
  const name = page.getByLabel('Name of the workspace Ada');
  await name.fill('Ada at home');
  await name.press('Enter');
  await expect(page.getByLabel('Name of the workspace Ada at home')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take Kitewright off the list' })).toHaveCount(0);

  await page.keyboard.press(`${KEY}+k`);
  await page.keyboard.type('personal');
  await page.getByRole('option', { name: /Switch to Ada at home/ }).click();
  await expect(menu(page, 'Ada at home Personal')).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Take Kitewright off the list' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Take off the list' }).click();
  await expect(page.getByText(/Kitewright" is off the list/)).toBeVisible();
  expect(await app.read('Sales/Pipeline.md')).toBe('Harbor Hotels\n');
});
