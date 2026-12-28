import { addDays, toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const today = toDay(new Date());
const server = 'Operations/Subscriptions/Server.md';

test.use({
  vault: {
    '.atlas/settings.json': '{"version":1}',
    [server]: `---\ntype: subscription\nprice: 90\ncurrency: GBP\nevery: week\nnext: ${addDays(today, 2)}\nowner: Ana # she knows\n---\nKeeps the pages.\n`,
    'Operations/Subscriptions/Broken.md': '---\ntype: [subscription\n---\nWords.\n',
    'Sales/Lamp.md': `---\ntype: subscription\nprice: €12\nevery: year\nnext: ${addDays(today, 60)}\n---\nLight.\n`,
  },
});

test('says what is paid next and what it costs, never in one sum', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Subscriptions' }).click();
  await expect(page).toHaveURL(/\/subscriptions$/);
  const costs = page.getByRole('region', { name: 'What it costs' });
  await expect(costs).toContainText('£390 a month, £4,680 a year');
  await expect(costs).toContainText('€1 a month, €12 a year');
  await expect(page.getByRole('list', { name: 'Paid next' }).getByRole('link')).toHaveText([/Server/, /Lamp/]);
  await expect(page.getByRole('alert')).toContainText('"Broken" is missing here');
});

test('marking as paid moves the day by one payment, and Undo takes it back', async ({ page, app }) => {
  const before = await app.read(server);
  await page.goto('/subscriptions');
  await page.getByRole('button', { name: 'Mark Server as paid' }).click();
  await expect.poll(() => app.read(server)).toContain(`next: ${addDays(today, 9)}`);
  expect(await app.read(server)).toContain('owner: Ana # she knows');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read(server)).toBe(before);
});

test('adds one with the form, which refuses a card number', async ({ page, app }) => {
  await page.goto('/subscriptions');
  await page.getByRole('button', { name: 'Add a subscription' }).click();
  const form = page.getByRole('dialog', { name: 'Add a subscription' });
  await expect(form).toContainText('Never write down card numbers or passwords');
  await form.getByLabel('Name').fill('Mail');
  await form.getByLabel('Price').fill('12,50');
  await form.getByLabel('Currency').fill('eur');
  await form.getByLabel('Next payment').fill(addDays(today, 5));
  await form.getByLabel('Owner').fill('4242 4242 4242 4242');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(form.getByRole('alert')).toContainText('card number');
  await form.getByLabel('Owner').fill('Ana');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('list', { name: 'Paid next' })).toContainText('€12.50 a month · Ana');
  expect(await app.read('Operations/Subscriptions/Mail.md')).toContain(`type: subscription\nprice: 12.5\ncurrency: EUR\nevery: month\nnext: ${addDays(today, 5)}\nstatus: active\nowner: Ana\n`);
});

test('a cancelled one goes apart and can come back', async ({ page, app }) => {
  await page.goto('/subscriptions');
  await page.getByRole('button', { name: 'More for Lamp' }).click();
  await page.getByRole('menuitem', { name: 'I cancelled it' }).click();
  await expect(page.getByRole('list', { name: 'Paid next' })).not.toContainText('Lamp');
  expect(await app.read('Sales/Lamp.md')).toContain('status: cancelled');
  await page.getByRole('region', { name: 'Ended' }).getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: 'Use again' }).click();
  await expect(page.getByRole('list', { name: 'Paid next' })).toContainText('Lamp');
});

test('a pasted list shows what was read before anything is saved', async ({ page, app }) => {
  await page.goto('/subscriptions');
  await page.getByRole('button', { name: 'Paste a list' }).click();
  await page.getByLabel('One subscription on each line').fill('Name,Price,Every\nPhone,£10,month\nPost,£4,week\nCard,4242 4242 4242 4242,year');
  await expect(page.getByRole('list', { name: 'What Atlas read' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('1 line left out');
  await page.getByRole('button', { name: 'Add 2 subscriptions' }).click();
  await expect.poll(() => app.read('Operations/Subscriptions/Post.md').catch(() => '')).toContain('every: week');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => app.read('Operations/Subscriptions/Post.md').catch(() => 'gone')).toBe('gone');
});

test('Today names a payment once its reminder has come', async ({ page }) => {
  await page.goto('/today');
  const soon = page.getByRole('region', { name: 'Paid soon' });
  await expect(soon.getByRole('link', { name: /Server/ })).toContainText('Payment · £90');
  await expect(soon).not.toContainText('Lamp');
  await page.goto('/settings/reminders');
  await page.getByLabel('Days before a payment').fill('1');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(soon).toBeHidden();
});
