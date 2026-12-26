import { addDays, toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());

test.use({
  vault: {
    '.atlas/settings.json': '{"version":1}',
    'Sales/Sales.md': 'Find the first ten customers.\n\n## Set up\n\n- [x] Write down who buys\n- [ ] Ring three of them\n- [ ] Set a first price\n',
    'Sales/Acme.md': `Uses [[Pricing]].\n\n- [ ] Send the offer due:${addDays(today, -2)}\n- [ ] Ask about the invoice\n`,
    'Sales/Playbooks/First email.md': '---\nskill: cold-email\n---\nWrite to someone new.\n',
    'Strategy/Pricing.md': 'One price for everyone.\n',
    'Inbox/Old idea.md': 'A shop window\n',
  },
});

test('an area opens with a click, and Back returns to all of them', async ({ page }) => {
  await page.goto('/company');
  const areas = page.getByRole('list', { name: 'Areas' });
  await expect(areas.getByText('1 of 3 steps done, 3 changed this week')).toBeVisible();
  await expect(areas.getByText('1 late')).toBeVisible();

  await areas.getByRole('link', { name: 'Sales' }).click();
  await expect(page).toHaveURL(/\/company\/sales$/);
  await expect(page.getByRole('region', { name: 'Set up' }).getByRole('checkbox')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Open tasks' })).toContainText('2 days late');
  await expect(page.getByRole('button', { name: 'Run First email' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/company$/);
  await expect(page.getByRole('region', { name: 'Set up' })).toBeHidden();
});

test('the arrow keys move between areas, and Escape goes back to the same name', async ({ page }) => {
  await page.goto('/company');
  const area = (name: string) => page.getByRole('list', { name: 'Areas' }).getByRole('link', { name, exact: true });
  await area('Strategy').focus();
  await page.keyboard.press('ArrowDown');
  await expect(area('Operations')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(area('Engineering')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/company\/engineering$/);
  await expect(area('Engineering')).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(/\/company\/sales$/);
  await expect(area('Sales')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/company$/);
  await expect(area('Sales')).toBeFocused();
});

test('ticking a set-up step changes the note', async ({ page, app }) => {
  await page.goto('/company/sales');
  await page.getByRole('checkbox', { name: 'Done: Ring three of them' }).click();
  await expect.poll(() => app.read('Sales/Sales.md')).toContain(`- [x] Ring three of them done:${today}`);
  await expect(page.getByRole('region', { name: 'Set up' })).toContainText('2 of 3');
  await expect(page.getByRole('region', { name: 'What happened' })).toContainText('Ring three of them');
});

test('a finished task leaves the list and can be taken back', async ({ page, app }) => {
  await page.goto('/company/sales');
  const tasks = page.getByRole('region', { name: 'Open tasks' });
  await tasks.getByRole('checkbox', { name: 'Done: Send the offer' }).click();
  await expect(tasks.getByText('Send the offer')).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tasks.getByText('Send the offer')).toBeVisible();
  expect(await app.read('Sales/Acme.md')).toContain('- [ ] Send the offer');
});

test('a thought goes to the inbox', async ({ page, app }) => {
  await page.goto('/company');
  const field = page.getByRole('textbox', { name: 'A new thought' });
  await field.fill('What if we rent out the tools?');
  await field.press('Enter');
  await expect(field).toHaveValue('');
  await expect(page.getByRole('region', { name: 'Comes in' })).toContainText('2 notes to sort');
  expect(await app.read('Inbox/What if we rent out the tools.md')).toContain('What if we rent out the tools?');
});

test('tasks and notes lead to their source', async ({ page }) => {
  await page.goto('/company');
  await page.getByRole('region', { name: 'Waiting for you' }).getByRole('link', { name: 'Send the offer' }).click();
  await expect(page).toHaveURL(/Acme/);
  await page.goBack();
  await page.getByRole('link', { name: 'Tidy up' }).last().click();
  await expect(page).toHaveURL(/\/tidy/);
});

test('an area without a plan offers to write one', async ({ page, app }) => {
  await page.goto('/company/people');
  await page.getByRole('button', { name: 'Plan People' }).click();
  await expect.poll(() => app.read('People/People.md').catch(() => '')).toContain('## Set up');
});

test('a narrow window shows everything in one column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/company/sales');
  await expect(page.getByRole('region', { name: 'Set up' })).toBeInViewport();
  await expect(page.getByRole('region', { name: 'What happened' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
