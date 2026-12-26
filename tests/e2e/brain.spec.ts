import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

test.use({
  vault: {
    'Strategy/Pricing.md': 'Three plans. See [[Pipeline]] and [[Roadmap]]. #plans\n\n- [ ] Ask two customers about the price\n',
    'Sales/Pipeline.md': 'Who may buy soon.',
    'Sales/Acme Foods.md': 'A customer.',
    'Product/Roadmap.md': 'What comes next.',
    'Inbox/Call with Ana.md': 'Ask about [[Pricing]].',
    'Templates/Call.md': '',
  },
});

const search = (page: Page) => page.getByRole('combobox', { name: 'Find a note' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Chosen note' });

test('finds a note, walks along its links and opens it, all with the keyboard', async ({ page, app }) => {
  await page.goto('/');
  // Templates do not count.
  await expect(page.getByRole('application', { name: /^Brain with 5 notes in 3 areas and 3 links/ })).toBeVisible();

  await search(page).focus();
  await page.keyboard.type('pri');
  await expect(page.getByRole('option', { name: 'Pricing' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?note=Strategy%2FPricing\.md$/);
  await expect(panel(page)).toContainText('Strategy');
  await expect(panel(page)).toContainText('Three plans.');

  await page.getByRole('checkbox', { name: 'Done: Ask two customers about the price' }).press('Space');
  await expect.poll(() => app.read('Strategy/Pricing.md')).toContain('- [x] Ask two customers');

  const connected = page.getByRole('list', { name: 'Connected notes' });
  await expect(connected.getByRole('button')).toHaveText(['Call with Ana', 'Pipeline', 'Roadmap']);
  await connected.getByRole('button', { name: 'Roadmap' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Roadmap' })).toBeFocused();
  await expect(page).toHaveURL(/Roadmap\.md$/);

  // Hops share one step in the history, and closing is a step of its own.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Roadmap' })).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);

  await page.goForward();
  await page.getByRole('button', { name: 'Open the note' }).press('Enter');
  await expect(page).toHaveURL(/\/note\/Product\/Roadmap\.md$/);
});

test('says so when nothing matches, and Escape empties the field first', async ({ page }) => {
  await page.goto('/?note=Sales%2FPipeline.md');
  await expect(panel(page)).toBeVisible();
  await search(page).fill('zzz');
  await expect(page.getByText('No note has this name.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search(page)).toHaveValue('');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('lists the notes of an area', async ({ page }) => {
  await page.goto('/');
  const sales = page.getByRole('list', { name: 'Areas' }).getByRole('button', { name: 'Sales, 2 notes' });
  await sales.click();
  await expect(sales).toHaveAttribute('aria-pressed', 'true');
  const notes = page.getByRole('list', { name: 'Notes in Sales' });
  await expect(notes.getByRole('button')).toHaveCount(2);
  await notes.getByRole('button', { name: 'Acme Foods' }).click();
  await expect(panel(page)).toContainText('A customer.');
  // Closing the note leads back to the area.
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(notes).toBeVisible();
  await sales.click();
  await expect(notes).toHaveCount(0);
});

test('points at notes in the picture itself', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?note=Strategy%2FPricing.md');
  const canvas = page.getByRole('application');
  await expect(canvas.locator('canvas')).toBeVisible();
  // The chosen note faces the viewer. Its name stands right beside it.
  const name = canvas.locator('[data-chosen]');
  await expect(name).toHaveText('Pricing');
  await page.waitForTimeout(300);
  const box = (await name.boundingBox())!;
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);

  // Look around the place where the note was until the card appears.
  const middle = (await canvas.boundingBox())!;
  let found = false;
  for (let dy = -60; dy <= 60 && !found; dy += 10) {
    for (let x = box.x - 60; x < box.x + 260 && !found; x += 10) {
      await page.mouse.move(Math.min(x, middle.x + middle.width - 5), box.y + 10 + dy);
      found = await page.getByText('Three plans.').isVisible();
      if (found) await page.mouse.down().then(() => page.mouse.up());
    }
  }
  expect(found).toBe(true);
  await expect(panel(page)).toContainText('Three plans.');
});

test('remembers how the brain should look', async ({ page }) => {
  await page.goto('/');
  const choose = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: 'Brain options' }).click();
    await page.getByRole('menuitemradio', { name }).click();
  };
  await choose('All names that fit');
  await choose('Turn by itself');
  await page.reload();
  await page.getByRole('button', { name: 'Brain options' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'All names that fit' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('menuitemradio', { name: 'Turn by itself' })).toHaveAttribute('aria-checked', 'false');
});

test.describe('without any notes', () => {
  // A folder with nothing in it at all opens the welcome screen instead.
  test.use({ vault: { 'Templates/Call.md': '' } });

  test('invites the first thought', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Every note you write becomes a point on this brain.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Capture the first thought' })).toBeVisible();
    await expect(page.getByRole('application', { name: /^Brain with 0 notes/ }).locator('canvas')).toBeVisible();
  });
});
