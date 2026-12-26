import type { Page } from '@playwright/test';
import { addDays, toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());

async function openCapture(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Capture a thought' }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+j');
}

test.describe('capture', () => {
  test.use({ vault: { 'Sales/Harbor Hotels.md': 'A customer.', 'Product/Search.md': 'Find notes.', 'Operations/Office.md': 'The address.' } });

  test('saves a thought to the inbox and takes it back', async ({ page, app }) => {
    await openCapture(page);
    await page.keyboard.type('Ask Harbor Hotels: yearly price?\nThey pay monthly now.');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.getByText('Saved "Ask Harbor Hotels yearly price" to the inbox.')).toBeVisible();
    expect(await app.read('Inbox/Ask Harbor Hotels yearly price.md')).toBe('Ask Harbor Hotels: yearly price?\nThey pay monthly now.\n');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => app.read('Inbox/Ask Harbor Hotels yearly price.md').catch(() => null)).toBeNull();
  });

  test('keeps the text when the window closes, and takes a suggestion with Tab', async ({ page, app }) => {
    await openCapture(page);
    await page.keyboard.type('customer wants a discount');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+j');
    await expect(page.getByLabel('Your thought')).toHaveValue('customer wants a discount');
    await expect(page.getByText('Looks like Sales')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => app.read('Sales/customer wants a discount.md').catch(() => null)).toBe('customer wants a discount\n');
  });

  test('takes a brain dump apart, and tasks go to today', async ({ page, app }) => {
    await openCapture(page);
    await page.getByLabel('Your thought').fill('- poster idea\n- raise prices\n- [ ] ring Ana tomorrow');
    await page.getByRole('switch', { name: 'Save as 2 notes and 1 task' }).click();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => app.read('Inbox/raise prices.md').catch(() => null)).toBe('raise prices\n');
    expect(await app.read('Inbox/poster idea.md')).toBe('poster idea\n');
    await expect.poll(() => app.read(`Daily/${today}.md`).catch(() => '')).toContain(`- [ ] ring Ana due:${addDays(today, 1)}`);
  });

  test('brings text files in', async ({ page, app }) => {
    await openCapture(page);
    await page.locator('input[type=file]').first().setInputFiles([
      { name: 'Old plan.txt', mimeType: 'text/plain', buffer: Buffer.from('See [[Ideas]]') },
      { name: 'Ideas.md', mimeType: 'text/markdown', buffer: Buffer.from('One') },
      { name: 'app.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') },
    ]);
    await expect(page.getByText('1 other file will be left out, such as "app.exe".')).toBeVisible();
    await page.getByRole('button', { name: 'Add 2 files' }).click();
    await expect(page.getByText('Added 2 notes to the inbox.')).toBeVisible();
    expect(await app.read('Inbox/Old plan.md')).toBe('See [[Ideas]]');
  });
});

test.describe('sorting the inbox', () => {
  test.use({
    vault: {
      'Inbox/Invoice for the lawyer.md': 'The invoice has the wrong tax number.',
      'Inbox/Ring Ana.md': 'She likes mornings.',
      'Inbox/Blue door.md': 'Blue door',
      'Inbox/Hotel idea.md': 'A yearly price for hotels. #hotels',
      'Sales/Harbor Hotels.md': 'Pays every month.',
      'Strategy/Links.md': '[[Hotel idea]]',
      'Operations/Office.md': 'The address.',
    },
  });

  test('works with the keyboard alone, and takes a step back', async ({ page, app }) => {
    await page.goto('/tidy');
    const name = page.getByLabel('Name of the note');
    /** Skips until this note is on the desk. */
    const lookAt = async (title: string): Promise<void> => {
      for (let i = 0; i < 4 && (await name.inputValue()) !== title; i++) await page.keyboard.press('s');
      await expect(name).toHaveValue(title);
    };
    await expect(name).toBeVisible();
    await lookAt('Invoice for the lawyer');
    await expect(page.locator(':focus')).toContainText('Operations');
    await page.keyboard.press('Enter');
    await expect.poll(() => app.read('Operations/Invoice for the lawyer.md').catch(() => null)).toContain('tax number');

    await expect(page.getByText('Moved "Invoice for the lawyer" to Operations.')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(name).toHaveValue('Invoice for the lawyer');
    expect(await app.read('Inbox/Invoice for the lawyer.md')).toContain('tax number');
    // Strategy, Sales, Operations
    await page.keyboard.press('3');
    await expect.poll(() => app.read('Operations/Invoice for the lawyer.md').catch(() => null)).toContain('tax number');
  });

  test('turns a note into a task, merges one and ends calmly', async ({ page, app }) => {
    await page.goto('/tidy');
    const name = page.getByLabel('Name of the note');
    await expect(name).toBeVisible();
    for (let left = 4; left > 0; left--) {
      await expect(page.getByText(`${5 - left} of 4`)).toBeVisible();
      const title = await name.inputValue();
      if (title === 'Ring Ana') {
        await page.keyboard.press('t');
        await page.getByLabel('What to do').fill('Ring Ana tomorrow');
        await page.keyboard.press('Enter');
      } else if (title === 'Hotel idea') {
        await page.keyboard.press('m');
        await page.getByLabel('Find a note').fill('harbor');
        await page.keyboard.press('Enter');
      } else await page.keyboard.press('Backspace');
    }
    await expect(page.getByRole('heading', { name: 'The inbox is empty' })).toBeVisible();
    await expect.poll(() => app.read(`Daily/${today}.md`).catch(() => '')).toContain(`- [ ] Ring Ana due:${addDays(today, 1)}\n  She likes mornings.`);
    await expect.poll(() => app.read('Sales/Harbor Hotels.md')).toContain('## Hotel idea');
    expect(await app.read('Sales/Harbor Hotels.md')).toContain('A yearly price for hotels. #hotels');
    expect(await app.read('Strategy/Links.md')).toBe('[[Harbor Hotels]]');

    // Every step can be taken back, with the links and the other notes it changed.
    for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByText('1 of 4')).toBeVisible();
    expect(await app.read('Strategy/Links.md')).toBe('[[Hotel idea]]');
    expect(await app.read('Sales/Harbor Hotels.md')).toBe('Pays every month.');
    expect(await app.read('Inbox/Ring Ana.md')).toBe('She likes mornings.');
    // The daily note was only made for the task, so it is gone too.
    await expect.poll(() => app.ctx.notebook.has(`Daily/${today}.md`)).toBe(false);
  });
});

test.describe('loose ends', () => {
  test.use({ vault: { 'Sales/Harbor Hotels.md': '[[Plan]]', 'Strategy/Plan.md': 'See [[Harbor Hotel]].', 'Product/Quiet.md': '' } });

  test('fixes a broken link and remembers what to leave', async ({ page, app }) => {
    await page.goto('/tidy/loose-ends');
    await page.getByRole('button', { name: 'Link to Harbor Hotels' }).click();
    await expect.poll(() => app.read('Strategy/Plan.md')).toBe('See [[Harbor Hotels]].');
    await page.getByRole('button', { name: 'Leave Quiet as it is' }).click();
    await expect(page.getByRole('heading', { name: 'No loose ends' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('You left 1 loose end as it is.')).toBeVisible();
    await page.getByRole('button', { name: 'Show it again' }).click();
    await expect(page.getByRole('link', { name: /^Quiet/ })).toBeVisible();
  });
});
