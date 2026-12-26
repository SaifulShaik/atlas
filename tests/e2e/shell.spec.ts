import { expect, hold, test } from './fixtures.ts';

test('moves between views with the sidebar, the address and the back button', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: /^Today/ }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page).toHaveTitle(/^Today/);
  await page.goBack();
  await expect(page).toHaveTitle(/^Brain/);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('switches the theme and remembers it', async ({ page, app }) => {
  await page.goto('/today');
  await page.getByRole('button', { name: 'My startup' }).click();
  await page.getByRole('menuitem', { name: 'Use the light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(app.ctx.settings.value.theme).toBe('light');
});

test('hides the sidebar and brings it back', async ({ page }) => {
  await page.goto('/today');
  await page.getByRole('button', { name: 'Hide the sidebar' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeHidden();
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeVisible();
});

test('uses a drawer on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/today');
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeHidden();
  await page.getByRole('button', { name: 'Open the menu' }).click();
  await page.getByRole('link', { name: 'Company' }).click();
  await expect(page).toHaveURL(/\/company$/);
  await expect(page.getByRole('navigation', { name: 'Views' })).toBeHidden();
});

test('remembers a shortcut pressed while the notes still load', async ({ page }) => {
  let answer = (): void => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/vault', async (route) => {
    await asked;
    await route.continue();
  });
  await page.goto('/today');
  await expect(page.getByLabel('Opening your notes')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+f');
  await expect(page).toHaveURL(/\/today$/);
  answer();
  await expect(page.getByRole('textbox', { name: 'Search all notes' })).toBeFocused();
});

test('a note that arrives while the list is on its way is not lost', async ({ page, app }) => {
  const list = await hold(page, '**/api/vault');
  await page.goto('/');
  await list.written;
  await app.ctx.notebook.create('Birch.md', 'New.\n');
  await page.waitForTimeout(300);
  list.release();
  await expect(page.getByRole('treeitem', { name: /Birch/ })).toBeVisible();
});
