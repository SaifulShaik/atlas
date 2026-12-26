import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const field = (page: Page) => page.getByRole('combobox', { name: 'Find a note or a command' });
const option = (page: Page, name: string | RegExp) => page.getByRole('option', { name });
const chosen = (page: Page) => page.locator('[role=option][aria-selected=true]');

test.use({
  vault: {
    'Sales/Acme Foods.md': '---\naliases: [Big customer]\ntags: [customer]\n---\n\n# Acme Foods\n\nThey want the yearly plan.\n\nCall them on Friday.\n',
    'Sales/Bright Dental.md': '#customer\n\nAsked for a discount.',
    'Strategy/Pricing.md': 'Three plans. Yearly costs less.',
    'Strategy/Goals.md': '- [ ] Agree on the yearly budget',
    'Inbox/Call with Ana.md': 'About the discount for [[Acme Foods]].',
  },
});

test.describe('palette', () => {
  test('opens a note with a few letters', async ({ page }) => {
    await page.goto('/today');
    await page.getByRole('button', { name: /^Find anything/ }).focus();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(field(page)).toBeFocused();
    await expect(page.getByRole('group', { name: 'Recent notes' }).getByRole('option')).toHaveCount(5);

    await page.keyboard.type('prcng');
    await expect(chosen(page)).toHaveText(/^Pricing/);
    await expect(chosen(page).locator('mark')).toHaveText(['Pr', 'c', 'ng']);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/note\/Strategy\/Pricing\.md$/);

    // Another tab, by alias.
    await page.keyboard.press('ControlOrMeta+o');
    await page.keyboard.type('big cust');
    await expect(chosen(page)).toContainText('Acme Foods');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page).toHaveURL(/Acme%20Foods\.md$/);
    await expect(page.getByRole('tab')).toHaveCount(2);
  });

  test('moves with the arrows, wraps, and gives the focus back', async ({ page }) => {
    await page.goto('/today');
    const button = page.getByRole('button', { name: /^Find anything/ });
    await button.click();
    await page.keyboard.type('a');
    await page.keyboard.press('ArrowUp');
    await expect(chosen(page)).toHaveText('Search all notes for "a"');
    await page.keyboard.press('ArrowDown');
    await expect(chosen(page)).toHaveAttribute('id', (await field(page).getAttribute('aria-activedescendant'))!);
    await expect(page.getByRole('dialog').getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  });

  test('finds lines inside notes without moving the choice', async ({ page }) => {
    await page.goto('/today');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('discount');
    const inside = page.getByRole('group', { name: 'Inside notes' });
    await expect(inside.getByRole('option')).toHaveCount(2);
    await inside.getByRole('option', { name: /Asked for a discount/ }).click();
    await expect(page).toHaveURL(/Bright%20Dental\.md#L3$/);
  });

  test('runs commands, lists tags and creates notes', async ({ page, app }) => {
    await page.goto('/today');
    await page.keyboard.press('ControlOrMeta+p');
    await expect(field(page)).toHaveValue('>');
    await page.keyboard.type('light');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('#cus');
    await expect(option(page, 'customer 2 notes')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('#customer ');
    await expect(page.getByRole('group', { name: 'Notes with #customer' }).getByRole('option')).toHaveCount(2);

    await field(page).fill('Launch party');
    await option(page, 'Create a note called "Launch party"').click();
    await expect(page).toHaveURL(/\/note\/Inbox\/Launch%20party\.md$/);
    expect(await app.read('Inbox/Launch party.md')).toBe('');
  });
});

test.describe('search', () => {
  test('finds words and jumps to the line', async ({ page }) => {
    await page.goto('/today');
    await page.keyboard.press('ControlOrMeta+Shift+f');
    const search = page.getByRole('textbox', { name: 'Search all notes' });
    await expect(search).toBeFocused();
    const steps = await page.evaluate(() => history.length);
    await page.keyboard.type('yearly', { delay: 20 });
    await expect(page.getByRole('main').getByRole('status')).toHaveText('3 notes');
    await expect(page).toHaveURL(/\/search\?q=yearly$/);
    expect(await page.evaluate(() => history.length)).toBe(steps);

    const line = page.getByRole('link', { name: 'They want the yearly plan.' });
    await expect(line.locator('mark')).toHaveText('yearly');
    while (!(await line.evaluate((element) => element === document.activeElement))) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/Acme%20Foods\.md#L8$/);

    await page.goBack();
    await expect(search).toHaveValue('yearly');
    await expect(line).toBeFocused();
  });

  test('writes filters into the search', async ({ page }) => {
    await page.goto('/search?q=yearly');
    const results = page.getByRole('list', { name: 'Results' }).getByRole('listitem');
    await expect(results).toHaveCount(3);
    await page.getByRole('button', { name: 'Only' }).click();
    await page.getByRole('menuitemradio', { name: 'With open tasks' }).click();
    await expect(page.getByRole('textbox', { name: 'Search all notes' })).toHaveValue('yearly is:task');
    await expect(results).toHaveCount(1);
    await page.getByRole('button', { name: 'Area' }).click();
    await page.getByRole('menuitemradio', { name: 'Sales' }).click();
    await expect(page.getByRole('heading', { name: 'No note matches this search' })).toBeVisible();
    await page.getByRole('button', { name: 'Search without filters' }).click();
    await expect(results).toHaveCount(3);
  });

  test('suggests titles for a typing mistake', async ({ page }) => {
    await page.goto('/search?q=Pircing');
    await page.getByRole('list', { name: 'Similar titles' }).getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL(/Pricing\.md$/);
  });
});

test.describe('search with long lines', () => {
  test.use({ vault: { 'Knowledge/Wide.md': `A line that goes on ${'and on '.repeat(60)}` } });

  test('keeps long lines inside the window', async ({ page }) => {
    await page.goto('/search?q=wide');
    await expect(page.getByRole('list', { name: 'Results' })).toBeVisible();
    const field = (await page.getByRole('textbox', { name: 'Search all notes' }).boundingBox())!;
    expect(field.x + field.width).toBeLessThan(page.viewportSize()!.width);
  });
});
