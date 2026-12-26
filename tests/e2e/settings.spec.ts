import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

test.use({
  vault: {
    'Sales/Pipeline.md': 'See [[Sales/Deals/Acme]].',
    'Sales/Deals/Acme.md': 'A customer.',
    'Strategy/Pricing.md': 'Three plans.',
    'Inbox/Idea.md': '',
  },
});

const button = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('button', { name });

test('renames an area together with its folder, and takes it back', async ({ page, app }) => {
  await page.goto('/settings/areas');
  const name = page.getByRole('textbox', { name: 'Name of the area Sales' });
  await name.fill('Strategy');
  await name.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Two areas are called "Strategy".');
  await name.fill('Customers');
  await name.press('Enter');
  await expect(page.getByRole('treeitem', { name: 'Customers, 2 notes' })).toBeVisible();
  expect(await app.read('Sales/Pipeline.md')).toContain('Acme');

  await button(page, 'Rename the folder to "Customers"').click();
  await expect.poll(() => app.read('Customers/Pipeline.md').catch(() => '')).toBe('See [[Customers/Deals/Acme]].');
  await expect(button(page, /Rename the folder/)).toHaveCount(0);
  expect(app.ctx.settings.value.areas.find((area) => area.id === 'sales')).toMatchObject({ name: 'Customers', folder: 'Customers' });

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read('Sales/Pipeline.md').catch(() => '')).toBe('See [[Sales/Deals/Acme]].');
  await expect(button(page, 'Rename the folder to "Customers"')).toBeVisible();
});

test('orders, colours, adds and removes areas', async ({ page, app }) => {
  const areas = () => app.ctx.settings.value.areas;
  await page.goto('/settings/areas');
  const down = button(page, 'Move Strategy down');
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Strategy is now 2 of 2.')).toBeAttached();
  await expect(down).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => areas().map((area) => area.name)).toEqual(['Strategy', 'Sales']);

  await button(page, /^Colour of Sales/).click();
  await page.getByRole('menuitemradio', { name: 'Violet, swap with Strategy' }).click();
  await expect(button(page, 'Colour of Sales: Violet')).toBeVisible();
  await expect(button(page, 'Colour of Strategy: Ochre')).toBeVisible();

  await button(page, 'Add an area').click();
  await page.getByRole('textbox', { name: 'Name of the new area' }).fill('Support');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('treeitem', { name: 'Support, empty' })).toBeVisible();

  await button(page, 'Options for Sales').click();
  await page.getByRole('menuitem', { name: 'Remove the area' }).click();
  await expect.poll(() => areas().map((area) => area.name)).toEqual(['Strategy', 'Support']);
  expect(await app.read('Sales/Deals/Acme.md')).toBe('A customer.');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect.poll(() => areas().map((area) => area.name)).toEqual(['Strategy', 'Sales', 'Support']);
});

test('saves by itself and shows mistakes next to the field', async ({ page, app }) => {
  await page.goto('/settings');
  const name = page.getByRole('textbox', { name: 'Company name' });
  await name.fill('Harbor Labs');
  await expect(page.getByRole('main').getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Harbor Labs' })).toBeVisible();
  expect(app.ctx.settings.value.name).toBe('Harbor Labs');
  await name.fill('');
  await name.blur();
  await expect(page.getByRole('alert')).toHaveText('Give the company a name.');

  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  const inbox = page.getByRole('textbox', { name: 'Inbox' });
  await inbox.fill('Sales');
  await inbox.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('The area "Sales" uses this folder.');
  await inbox.fill('Later');
  await inbox.press('Enter');
  await expect.poll(() => app.read('Later/Idea.md').catch(() => null)).toBe('');
  await expect(page.getByRole('treeitem', { name: 'Later, 1 note' })).toBeVisible();

  await page.getByRole('switch', { name: 'Load pictures from the web' }).click();
  await expect(button(page, 'Reload the page')).toBeVisible();
});

test('shows every shortcut and the way to the source', async ({ page }) => {
  await page.goto('/settings/keys');
  await page.getByRole('searchbox', { name: 'Find a shortcut' }).fill('capture');
  await expect(page.getByRole('main').getByRole('term')).toHaveText(['Capture a thought']);
  await page.getByRole('link', { name: 'About' }).click();
  const source = page.getByRole('link', { name: 'github.com/SaifulShaik/atlas' });
  await expect(source).toHaveAttribute('href', 'https://github.com/SaifulShaik/atlas');
  await expect(source).toHaveAttribute('rel', 'noopener noreferrer');
});
