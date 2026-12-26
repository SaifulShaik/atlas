import * as fs from 'node:fs/promises';
import type { Run } from '../../shared/types.ts';
import { DRAFT, fakeClaude, type FakeClaude } from '../helpers/skills.ts';
import { expect, test as base, hold } from './fixtures.ts';

const NOTE = 'The price is 20 a month.\n\nIt was 15 last year.\n\nWe look at it again in spring.\n';

const test = base.extend<{ claude: FakeClaude }>({
  // Before the app, because the app looks for the command when it starts.
  claude: [
    async ({}, use) => {
      const claude = await fakeClaude();
      await use(claude);
      await claude.remove();
    },
    { auto: true },
  ],
});
test.use({
  vault: {
    // All eight areas, also the ones without a folder.
    '.atlas/settings.json': '{"version":1}',
    'Strategy/Pricing.md': NOTE,
    'Strategy/Playbooks/Check the price.md': '---\nskill: price-check\n---\nSay who pays more after the change.\n',
    'Sales/Clock tower.md': '# Clock tower\n\nA customer who may leave.\n',
    'Inbox/Later.md': 'Later',
  },
});

const runs = async (dir: string): Promise<Run[]> => {
  const files = await fs.readdir(`${dir}/.atlas/runs`);
  return Promise.all(files.map(async (name) => JSON.parse(await fs.readFile(`${dir}/.atlas/runs/${name}`, 'utf8')) as Run));
};

test('a skill writes a draft, and a yes saves it', async ({ page, app, claude }) => {
  await claude.play({ kind: 'draft', pace: 250, reads: [{ name: 'Read', input: { file_path: 'Strategy/Pricing.md' } }, { name: 'Grep', input: { pattern: 'price' } }] });
  await page.goto('/skills');
  await expect(page.getByRole('searchbox', { name: 'Find a skill' })).toBeFocused();
  await page.keyboard.type('price');
  await page.getByRole('list', { name: 'Skills', exact: true }).getByRole('link', { name: /Price check/ }).click();

  const skill = page.getByRole('complementary', { name: 'Chosen skill' });
  await expect(skill.getByRole('heading', { name: 'Price check', level: 2 })).toBeVisible();
  await expect(skill.getByText('Atlas never runs them')).toBeVisible();
  await expect(skill.getByText('Work out who pays more and who pays less.')).toBeVisible();
  await skill.getByRole('button', { name: 'Use this skill' }).click();

  const dialog = page.getByRole('dialog', { name: 'Use a skill' });
  await expect(dialog.getByText('nothing is saved before you say yes')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Start' })).toBeDisabled();
  await dialog.getByLabel('What should it do?').fill('Compare the two prices');
  await dialog.getByRole('group', { name: 'Note' }).getByRole('button', { name: 'Choose' }).click();
  await page.keyboard.type('pric');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Pricing', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Start' }).click();

  await page.getByRole('button', { name: 'Watch' }).click();
  const steps = page.getByRole('list', { name: 'Steps so far' });
  await expect(steps).toContainText('Reading Pricing');
  await expect(steps).toContainText('Searching for price');
  await expect(page.getByRole('heading', { name: DRAFT.title, level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Waiting for you/ }).first()).toContainText('1');
  await expect(page.getByText('Small places pay less with the new price.')).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('Price for villages');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Meta+Enter');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText('Saved "Price for villages".')).toBeVisible();
  expect(await app.read('Strategy/Price for villages.md')).toBe(DRAFT.content);
  await expect(page.getByText('Everything is decided')).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Price for villages', level: 1 })).toBeVisible();
  await expect.poll(() => app.read('Strategy/Price for villages.md').catch(() => 'gone')).toBe('gone');
});

test('changes to a note are shown line by line, and a newer note is not overwritten', async ({ page, app, claude }) => {
  await claude.play({ kind: 'draft', answer: { title: 'Pricing', summary: 'A clearer price.', content: NOTE.replace('20 a month', '24 a month') } });
  await page.goto('/note/Strategy/Pricing.md');
  await page.getByRole('button', { name: 'Use a skill' }).click();
  const dialog = page.getByRole('dialog', { name: 'Use a skill' });
  // Skills that fit the note come first.
  await expect(dialog.getByRole('option').first()).toContainText('Price check');
  await page.keyboard.press('Enter');
  await dialog.getByLabel('What should it do?').fill('Raise the price');
  await dialog.getByText('Suggest changes to this note').click();
  await dialog.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Watch' }).click();

  const changes = page.getByRole('group', { name: 'Changes in the note' });
  await expect(changes).toContainText('Removed: The price is 20 a month.');
  await expect(changes).toContainText('Added: The price is 24 a month.');
  await page.getByText('Whole note').click();
  await expect(page.getByText('We look at it again in spring.')).toBeVisible();

  const newer = NOTE.replace('in spring', 'in May');
  await fs.writeFile(`${app.dir}/Strategy/Pricing.md`, newer);
  await page.getByRole('button', { name: 'Apply the changes' }).click();
  await expect(page.getByRole('alert')).toContainText('nothing was saved yet');
  expect(await app.read('Strategy/Pricing.md')).toBe(newer);
  await page.getByRole('button', { name: 'Apply the changes' }).click();
  await expect(page.getByText('Changed "Pricing".')).toBeVisible();
  expect(await app.read('Strategy/Pricing.md')).toBe(newer.replace('20 a month', '24 a month'));
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read('Strategy/Pricing.md')).toBe(newer);
});

test('drafts can be decided with the keyboard alone', async ({ page, app, claude }) => {
  for (const title of ['First', 'Second', 'Third']) {
    await claude.play({ kind: 'draft', answer: { ...DRAFT, title } });
    const run = await app.ctx.runs.start({ skillId: 'price-check', notePath: null, instruction: `Write ${title}`, mode: 'new' });
    await expect.poll(() => app.ctx.runs.list().find(({ id }) => id === run.id)!.status).toBe('waiting');
  }
  await page.goto('/review');
  const title = page.getByRole('heading', { level: 1 }).nth(1);
  await expect(title).toHaveText('Third');
  await page.keyboard.press('j');
  await expect(title).toHaveText('Second');
  await page.keyboard.press('x');
  await expect(page.getByText('Discarded "Second".')).toBeVisible();
  await expect(title).toHaveText('First');
  await expect(title).toBeFocused();
  await page.keyboard.press('k');
  await expect(title).toHaveText('Third');

  await page.keyboard.press('c');
  await page.keyboard.type('Make it shorter');
  await claude.play({ kind: 'draft', answer: { ...DRAFT, title: 'Shorter' } });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await expect(title).toHaveText('Shorter');
  await expect(page.getByRole('list', { name: 'Waiting for you' }).getByRole('link')).toHaveCount(2);
  await page.keyboard.press('a');
  await expect(page.getByText('Saved "Shorter".')).toBeVisible();
  expect(await app.read('Strategy/Shorter.md')).toBe(DRAFT.content);
  expect((await runs(app.dir)).map(({ status }) => status).sort()).toEqual(['approved', 'rejected', 'rejected', 'waiting']);

  await page.getByRole('button', { name: /Decided/ }).click();
  await expect(page.getByRole('list', { name: 'Decided' })).toContainText('Replaced');
});

test('a run can be stopped, and tried again', async ({ page, claude }) => {
  await claude.play({ kind: 'hang' });
  await page.goto('/skills');
  await page.getByRole('button', { name: 'Run Check the price' }).click();
  const dialog = page.getByRole('dialog', { name: 'Use a skill' });
  await expect(dialog.getByLabel('What should it do?')).toHaveValue('Say who pays more after the change.');
  await dialog.getByRole('button', { name: 'Start' }).click();
  await page.goto('/review');
  await expect(page.getByText('Reading the skill').first()).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText('You stopped this.')).toBeVisible();
  await claude.play({ kind: 'broken' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toContainText('did not send a draft that Atlas can read');
});

test('a draft cannot load anything from the web', async ({ page, app, claude }) => {
  const content = 'Look: ![a](https://example.com/spy.png?note=secret) <img src="https://example.com/b.png">\n\nSee https://example.com/page.\n';
  await claude.play({ kind: 'draft', answer: { ...DRAFT, content } });
  await app.ctx.settings.update({ remoteImages: true });
  const asked: string[] = [];
  page.on('request', (request) => request.url().includes('example.com') && asked.push(request.url()));
  const { id } = await app.ctx.runs.start({ skillId: 'price-check', notePath: null, instruction: 'Go', mode: 'new' });
  await page.goto(`/review/${id}`);
  await expect(page.getByText('check these 3 addresses yourself')).toBeVisible();
  await expect(page.getByText('Look:')).toBeVisible();
  expect(await page.locator('main img').count()).toBe(0);
  expect(asked).toEqual([]);
});

test('skills are found, sorted and starred', async ({ page, app }) => {
  await page.goto('/skills');
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('button', { name: /Marketing/ }).click();
  const list = page.getByRole('list', { name: 'Skills', exact: true });
  await expect(list.getByRole('link')).toHaveCount(2);
  await page.getByRole('searchbox').press('ArrowDown');
  await page.keyboard.press('Enter');
  const skill = page.getByRole('complementary', { name: 'Chosen skill' });
  await skill.getByRole('button', { name: 'Keep it on top' }).click();
  await skill.getByLabel('Area').selectOption('Sales');
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect.poll(async () => JSON.parse(await app.read('.atlas/settings.json')).skills).toMatchObject({ starred: ['landing-page-copy'], areas: { 'landing-page-copy': 'sales' } });
  await skill.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('button', { name: /All/ }).click();
  await expect(page.getByRole('list', { name: 'Starred' }).getByRole('link')).toHaveText([/Landing page copy/]);
  await page.getByRole('searchbox').fill('zzzz');
  await expect(page.getByText('No skill fits')).toBeVisible();
});

test('a skill becomes a playbook', async ({ page, app }) => {
  await page.goto('/skills/month-close');
  await page.getByRole('button', { name: 'Save as a playbook' }).click();
  await expect(page).toHaveURL(/Operations\/Playbooks\/Month%20close\.md/);
  expect(await app.read('Operations/Playbooks/Month close.md')).toMatch(/^---\nskill: month-close\n---\n/);
  await expect(page.getByRole('button', { name: 'Run this playbook' })).toBeVisible();
});

test('without Claude Code the rest works, and the view says what to do', async ({ page }) => {
  process.env.ATLAS_CLAUDE = '/nowhere/claude';
  await page.goto('/skills');
  await expect(page.getByRole('alert')).toContainText('was not found on this computer');
  await expect(page.getByRole('link', { name: 'How to get it' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Skills', exact: true }).getByRole('link')).not.toHaveCount(0);
});

test('a draft that is done while the list is on its way is not lost', async ({ page, app, claude }) => {
  await claude.play({ kind: 'draft', pace: 400 });
  const { id } = await app.ctx.runs.start({ skillId: 'price-check', notePath: null, instruction: 'Go', mode: 'new' });
  const list = await hold(page, '**/api/runs');
  await page.goto(`/review/${id}`);
  await list.written;
  await expect.poll(() => app.ctx.runs.list().find((run) => run.id === id)?.status).toBe('waiting');
  await page.waitForTimeout(300);
  list.release();
  await expect(page.getByRole('button', { name: /^Save/ }).first()).toBeVisible();
});
