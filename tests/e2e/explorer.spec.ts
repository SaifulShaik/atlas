import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const row = (page: Page, name: string | RegExp) => page.getByRole('treeitem', { name, exact: typeof name === 'string' });

test.use({
  vault: {
    'Sales/Pipeline.md': 'See [[Pricing]].',
    'Sales/Deals/Acme Foods.md': 'A customer.',
    'Strategy/Pricing.md': 'Three plans.',
    'Inbox/Call with Ana.md': 'Ask about [[Acme Foods]].',
    'Templates/Call.md': '',
  },
});

test('creates, renames, moves and trashes notes with the keyboard', async ({ page, app }) => {
  await page.goto('/today');
  await row(page, 'Strategy, 1 note').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'Pricing')).toBeFocused();
  await page.keyboard.press('ArrowLeft');

  // The buttons of the focused row are one Tab away.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const name = page.getByRole('textbox', { name: 'Name of the note' });
  await name.fill('Goals/2027');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('A name cannot contain /');
  await name.fill('Goals');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/note\/Strategy\/Goals\.md$/);
  await expect(row(page, 'Goals')).toHaveAttribute('aria-current', 'page');

  await row(page, 'Pricing').focus();
  await page.keyboard.press('F2');
  await page.keyboard.type('Plans and prices');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Plans and prices')).toBeFocused();
  await expect.poll(() => app.read('Sales/Pipeline.md')).toBe('See [[Plans and prices]].');

  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Move to…' }).press('Enter');
  await page.getByRole('combobox', { name: 'Find a folder' }).pressSequentially('deals');
  await page.keyboard.press('Enter');
  await expect.poll(() => app.read('Sales/Deals/Plans and prices.md').catch(() => '')).toBe('Three plans.');

  // The focus stays where the note was, ready for the next one.
  await expect(row(page, /^Sales/)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(row(page, 'Goals')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(row(page, 'Goals')).toHaveCount(0);
  await expect(row(page, /^Sales/)).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(row(page, 'Goals')).toBeVisible();
});

test('moves a note by dragging it, and Escape cancels', async ({ page, app }) => {
  await page.goto('/note/Inbox/Call%20with%20Ana.md');
  const note = row(page, 'Call with Ana');
  const sales = row(page, 'Sales, 2 notes');
  const drag = async (): Promise<void> => {
    await note.hover();
    await page.mouse.down();
    await sales.hover();
    await sales.hover({ position: { x: 90, y: 12 } });
  };

  await drag();
  // Resting on a closed folder opens it.
  await expect(row(page, 'Deals, 1 note')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(row(page, 'Deals, 1 note')).toHaveCount(0);
  expect(await app.read('Inbox/Call with Ana.md')).toContain('Ask about');

  await drag();
  await row(page, 'Deals, 1 note').hover();
  await page.mouse.up();
  await expect(page).toHaveURL(/\/note\/Sales\/Deals\/Call%20with%20Ana\.md$/);
  await expect(page.getByRole('status')).toContainText('Moved to Sales/Deals');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read('Inbox/Call with Ana.md').catch(() => '')).toContain('Ask about');
});

test('renames an area together with its folder', async ({ page, app }) => {
  await page.goto('/note/Sales/Deals/Acme%20Foods.md');
  await row(page, 'Sales, 2 notes').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'New name for Sales' }).fill('Customers');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Customers, 2 notes')).toBeFocused();
  await expect(page).toHaveURL(/\/note\/Customers\/Deals\/Acme%20Foods\.md$/);
  await expect(row(page, 'Acme Foods')).toHaveAttribute('aria-level', '3');
  expect(app.ctx.settings.value.areas.find((area) => area.id === 'sales')).toMatchObject({ name: 'Customers', folder: 'Customers' });
});

test('makes folders and removes only empty ones', async ({ page }) => {
  await page.goto('/today');
  await row(page, /^Strategy/).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New folder' }).click();
  await page.getByRole('textbox', { name: 'Name of the folder' }).fill('Hiring');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Hiring, empty')).toBeFocused();
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(row(page, 'Hiring, empty')).toHaveCount(0);

  await row(page, /^Sales/).click();
  await row(page, 'Deals, 1 note').focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('status')).toContainText('"Deals" still holds a note');
  await expect(row(page, 'Deals, 1 note')).toBeVisible();
});

test.describe('with many notes', () => {
  test.use({ vault: Object.fromEntries(Array.from({ length: 800 }, (_, i) => [`Sales/Customer ${i + 1}.md`, ''])) });

  test('draws only the rows on screen and still reaches all of them', async ({ page }) => {
    await page.goto('/note/Sales/Customer%20400.md');
    // The open note is in sight, and the page does not hold hundreds of rows.
    await expect(row(page, 'Customer 400')).toBeInViewport();
    expect(await page.getByRole('treeitem').count()).toBeLessThan(80);
    await row(page, 'Customer 400').focus();
    // Letters belong together only when they come quickly, and a busy computer may be slow.
    await page.clock.setFixedTime(new Date());
    await page.keyboard.type('customer 79');
    await expect(row(page, 'Customer 790')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('[role=treeitem]:focus')).toBeInViewport();
    await page.keyboard.press('Home');
    await expect(row(page, 'Sales, 800 notes')).toBeFocused();
    await expect(row(page, 'Sales, 800 notes')).toBeInViewport();
  });
});
