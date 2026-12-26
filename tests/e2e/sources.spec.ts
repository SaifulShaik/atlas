import nodePath from 'node:path';
import { fakeClaude, type FakeClaude, type World } from '../helpers/skills.ts';
import { expect, test } from './fixtures.ts';

const FOLDER = 'folder-airfield';
const WORLD: World = {
  notion: [
    { id: '1'.repeat(32), title: 'Prices', text: 'Forty a month.' },
    { id: '2'.repeat(32), title: 'Fair', text: 'Eighty seats.' },
    { id: '3'.repeat(32), title: 'People', text: 'Ana sells.' },
  ],
  drive: [{ id: 'file-old-plan', title: 'Old plan', parent: FOLDER, text: 'We start in May.' }],
};

let claude: FakeClaude;
test.beforeEach(async () => {
  claude = await fakeClaude({});
  await claude.play({ kind: 'draft', world: WORLD });
});
test.afterEach(() => claude.remove());
test.use({ vault: { 'Sales/Pipeline.md': 'x\n' } });

test('learns from Notion: switch on, read, leave one out, save the rest, take it back', async ({ page, app }) => {
  await page.goto('/settings/sources');
  await expect(page.getByRole('button', { name: 'Learn from Notion' })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Let Atlas read Notion' }).check();
  await page.getByLabel('Pages from Notion in one go').selectOption('10');
  await page.getByRole('button', { name: 'Learn from Notion' }).click();

  await expect(page.getByRole('heading', { name: '3 summaries' })).toBeVisible();
  await expect(page.getByText('Read 3 of 3 pages')).toBeVisible();
  await page.getByLabel('Read the summary of "Prices"').click();
  await expect(page.getByRole('heading', { name: 'Facts and numbers' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the original of "Prices"' })).toHaveAttribute('href', `https://www.notion.so/${'1'.repeat(32)}`);
  expect(app.ctx.notebook.has('Sources/Notion/Prices.md')).toBe(false);

  await page.getByRole('checkbox', { name: 'Save "People"' }).uncheck();
  await page.getByRole('button', { name: 'Save 2 of 3' }).click();
  await expect.poll(() => app.ctx.notebook.has('Sources/Notion/Prices.md')).toBe(true);
  expect(app.ctx.notebook.has('Sources/Notion/People.md')).toBe(false);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).or(page.getByRole('button', { name: 'Undo' })).first().click();
  await expect(page.getByRole('heading', { name: '3 summaries' })).toBeVisible();
  await expect.poll(() => app.ctx.notebook.has('Sources/Notion/Prices.md')).toBe(false);

  await page.goto('/settings/sources');
  await expect(page.getByText('3 pages read so far.')).toBeVisible();
  await page.getByRole('button', { name: 'Forget what was read in Notion' }).click();
  await expect(page.getByText('3 pages read so far.')).toBeHidden();
});

test('reads Google Drive only once it knows the folder', async ({ page, app }) => {
  await page.goto('/settings/sources');
  const drive = page.getByRole('switch', { name: 'Let Atlas read Google Drive' });
  await expect(drive).toBeDisabled();
  const field = page.getByLabel('Folder', { exact: true });
  await field.fill('https://drive.google.com/drive/my-drive');
  await field.press('Enter');
  await expect(page.getByText('That is not the address of a folder in Google Drive.')).toBeVisible();
  await field.fill(`https://drive.google.com/drive/folders/${FOLDER}?usp=sharing`);
  await field.press('Enter');
  await drive.check();
  await page.getByRole('button', { name: 'Learn from Google Drive' }).click();
  await expect(page.getByRole('heading', { name: '1 summary' })).toBeVisible();
  await page.keyboard.press('a');
  await expect.poll(() => app.ctx.notebook.has('Sources/Google Drive/Old plan.md')).toBe(true);
});

test('says when nothing is new, and can be stopped with what it has', async ({ page, app }) => {
  await app.ctx.runs.sources.set('notion', { on: true });
  await claude.play({ kind: 'draft', world: { notion: Array.from({ length: 9 }, (_, i) => ({ id: `${i}`.repeat(32), title: `Page ${i}`, text: `Words ${i}` })) }, pace: 250 });
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: 'Learn from Notion' }).click();
  await expect(page.getByLabel('Steps so far').getByText('Reading pages 5 to 8 of 9')).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('heading', { name: '4 summaries' })).toBeVisible();
  await expect(page.getByText('The next time goes on from here.')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();

  await claude.play({ kind: 'draft', world: { notion: [] } });
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: 'Learn from Notion' }).click();
  await expect(page.getByText('There are no pages that Claude can read there.')).toBeVisible();
});

test.describe('with several workspaces', () => {
  test.use({ listed: true });

  test('the switches of one workspace do not show in another', async ({ page, app }) => {
    await app.ctx.runs.sources.set('notion', { on: true });
    await page.goto('/settings/sources');
    await expect(page.getByRole('switch', { name: 'Let Atlas read Notion' })).toBeChecked();
    const { id } = await app.workspaces.add({ name: 'Private', kind: 'personal', folder: nodePath.join(app.aside, 'Private') });
    await app.workspaces.switchTo(id, app.workspaces.ctx);
    expect(app.workspaces.ctx.runs.sources.info().notion.on).toBe(false);
  });
});
