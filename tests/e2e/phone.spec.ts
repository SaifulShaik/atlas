import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { type Browser, type BrowserContext, type Page } from '@playwright/test';
import { start, type Running } from '../../server/main.ts';
import { fakeMac } from '../helpers/phone.ts';
import { makeVault } from '../helpers/browser.ts';
import { expect, test as base } from './fixtures.ts';

/** A server with an invented Mac app and an invented network. Everything stays on 127.0.0.1. */
const test = base.extend<{ mac: ReturnType<typeof fakeMac>; config: string }>({
  mac: async ({}, use) => use(fakeMac()),
  config: async ({}, use) => {
    const config = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-phone-'));
    await use(config);
    await fs.rm(config, { recursive: true, force: true });
  },
  app: async ({ vault, mac, config }, use) => {
    process.env.ATLAS_STILL = '1';
    const dir = await makeVault(vault);
    const app: Running = await start({ vaultDir: dir, dev: process.env.ATLAS_DEV === '1', phone: { dir: config, link: mac.link, quiet: 50, door: { port: 0, address: async () => '127.0.0.1' } } });
    await use({ ...app, dir, aside: dir, read: (path) => fs.readFile(`${dir}/${path}`, 'utf8') });
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  },
});

const day = (ahead: number): string => new Date(Date.now() + ahead * 24 * 60 * 60_000).toLocaleDateString('sv');

test.use({
  vault: {
    'Sales/Pipeline.md': '# Next\n\n- [ ] Ring Ana due:2020-01-02\n',
    'Finance/Rent.md': `---\ntype: subscription\nprice: 90\ncurrency: EUR\nevery: month\nnext: ${day(9)}\n---\n`,
    'Daily/Routines/My day.md': '---\ntype: routine\n---\n\n- 07:00 Walk\n',
    'Daily/Events/Call Ana.md': `---\ntype: event\ndate: ${day(0)}\nstart: 10:00\n---\n`,
    'Sales/Slow page.md': '---\ntype: defect\nseverity: 2\nstatus: open\n---\n',
  },
});

/** Connects a phone the way a person does, with the code from the settings. */
async function connect(browser: Browser, page: Page, app: Running): Promise<{ phone: Page; context: BrowserContext }> {
  await page.goto('/settings/phone');
  const access = page.getByRole('switch', { name: 'Let connected phones in' });
  if (!(await access.isChecked())) await access.click();
  await page.getByRole('button', { name: 'Connect a phone' }).click();
  await expect(page.getByRole('img', { name: 'QR code to connect a phone' })).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.url });
  await page.getByRole('button', { name: 'Copy the link' }).click();
  await expect(page.getByText('Copied the link. It works once.')).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const phone = await context.newPage();
  await phone.goto(url);
  // The code is gone from the address before anything else happens.
  expect(phone.url()).toMatch(/\/pair$/);
  await phone.getByLabel('Name of this phone').fill('Test phone');
  await phone.getByRole('button', { name: 'Connect' }).click();
  await expect(phone.getByRole('button', { name: 'Open the menu' })).toBeVisible();
  return { phone, context };
}

test('reminders go to the Reminders app only after the switch, and can be taken out again', async ({ page, mac }) => {
  await page.goto('/settings/phone');
  const reminders = page.getByRole('switch', { name: 'Put reminders into Apple Reminders' });
  await expect(reminders).not.toBeChecked();
  expect(mac.mac.asked.filter(({ ask }) => ask.startsWith('reminders.'))).toEqual([]);
  await expect(page.getByLabel('Time of day')).toHaveValue('09:00');
  await reminders.click();
  await expect(page.getByText('2 reminders in the list "Atlas" of iCloud')).toBeVisible();
  expect(mac.mac.lists.business!.map(({ title }) => title)).toEqual([expect.stringContaining('Rent'), expect.stringContaining('Rent')]);
  await page.getByLabel('Time of day').fill('07:30');
  await page.getByLabel('Time of day').press('Enter');
  await expect.poll(() => mac.mac.lists.business![0]!.at).toContain('07:30');
  await reminders.click();
  await expect.poll(() => mac.mac.lists.business).toEqual([]);
});

test('macOS saying no leaves the switch off, with words about what to do', async ({ page, mac }) => {
  mac.mac.access = 'no';
  await page.goto('/settings/phone');
  await page.getByRole('switch', { name: 'Put reminders into Apple Reminders' }).click();
  await expect(page.getByRole('alert')).toContainText('System Settings');
  await expect(page.getByRole('switch', { name: 'Put reminders into Apple Reminders' })).not.toBeChecked();
});

test('a calendar file can be saved', async ({ page }) => {
  await page.goto('/settings/phone');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save calendar file' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.ics$/);
  expect(await fs.readFile((await file.path())!, 'utf8')).toContain('SUMMARY:');
});

test('a phone connects, works with the notes, and is out after it was removed', async ({ page, app, browser }) => {
  const { phone, context } = await connect(browser, page, app);
  const errors: string[] = [];
  phone.on('pageerror', (error) => errors.push(String(error)));
  await expect(page.getByText('Test phone', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR code to connect a phone' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Connected phones in this Wi-Fi can open Atlas.' })).toBeVisible();

  // It does not offer what it may not do.
  await phone.getByRole('button', { name: 'Open the menu' }).click();
  const views = phone.getByRole('navigation', { name: 'Views' });
  await expect(views.getByRole('link', { name: 'Today' })).toBeVisible();
  for (const name of ['Skills', 'Tidy up', 'Waiting for you']) await expect(views.getByRole('link', { name })).toHaveCount(0);

  // Tick a task.
  await views.getByRole('link', { name: 'Today' }).click();
  await phone.getByRole('checkbox', { name: /Ring Ana/ }).click();
  await expect.poll(() => app.read('Sales/Pipeline.md')).toContain('- [x] Ring Ana');

  // Capture a thought. A phone cannot take a new note away again, so it offers no Undo.
  await phone.getByRole('button', { name: 'Capture a thought' }).last().click();
  await phone.getByLabel('Your thought').fill('A thought from the sofa');
  await phone.getByRole('button', { name: /^Save/ }).click();
  const said = phone.getByRole('status').locator('div', { hasText: 'Saved "A thought from the sofa"' });
  await expect(said).toBeVisible();
  await expect(said.getByRole('button', { name: 'Close message' })).toBeVisible();
  await expect(said.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  expect(await app.read('Inbox/A thought from the sofa.md')).toContain('sofa');

  // Write in a note.
  await phone.goto(`${new URL(phone.url()).origin}/note/Sales/Pipeline.md`);
  await phone.locator('.cm-content').click();
  await phone.keyboard.type('From the phone. ');
  await expect.poll(() => app.read('Sales/Pipeline.md')).toContain('From the phone.');

  await phone.goto(`${new URL(phone.url()).origin}/settings`);
  await expect(phone.getByRole('heading', { name: 'This works only on your computer' })).toBeVisible();
  expect(errors).toEqual([]);

  await page.getByRole('button', { name: 'Remove Test phone' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(phone.getByRole('heading', { name: 'Connect this phone' })).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test('the pages of the phone fit, have names for every control, and letters large enough for iOS', async ({ page, app, browser }) => {
  const { phone, context } = await connect(browser, page, app);
  const { origin } = new URL(phone.url());
  const shots = process.env.ATLAS_SHOTS;
  for (const view of ['/', '/company', '/company/sales', '/today', '/calendar/day', '/calendar/week', '/calendar/routine', '/subscriptions', '/defects', '/search?q=Ana', '/note/Sales/Pipeline.md']) {
    await phone.goto(origin + view);
    await expect(phone.getByRole('main')).toBeVisible();
    await phone.waitForTimeout(400);
    if (shots) await phone.screenshot({ path: `${shots}/${view.replace(/\W+/g, '-')}.png` });
    const found = await phone.evaluate(() => {
      const seen = (one: Element): boolean => one.checkVisibility({ visibilityProperty: true });
      const fields = [...document.querySelectorAll<HTMLElement>('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable=true]')].filter(seen);
      const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea')].filter(seen);
      return {
        small: fields.filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16).map((field) => field.outerHTML.slice(0, 120)),
        nameless: controls.filter((control) => !(control.ariaLabel || control.getAttribute('aria-labelledby') || control.title || control.innerText.trim() || (control as HTMLInputElement).labels?.length)).map((control) => control.outerHTML.slice(0, 120)),
        wide: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(found, view).toEqual({ small: [], nameless: [], wide: 0 });
  }
  await context.close();
});

test('asks for nothing it may not have, and rests like every page', async ({ page, app, browser }) => {
  const { phone, context } = await connect(browser, page, app);
  const refused: string[] = [];
  phone.on('response', (response) => response.status() >= 400 && refused.push(`${response.status()} ${new URL(response.url()).pathname}`));
  const { origin } = new URL(phone.url());
  for (const view of ['/', '/company', '/company/sales', '/today', '/today/review', '/calendar', '/calendar/routine', '/subscriptions', '/defects', '/note/Sales/Pipeline.md']) {
    await phone.goto(origin + view);
    await phone.waitForTimeout(400);
  }
  expect(refused).toEqual([]);
  const asked: string[] = [];
  phone.on('request', (request) => asked.push(request.url()));
  await phone.waitForTimeout(3000);
  expect(asked).toEqual([]);
  await context.close();
});

test('a connected phone reads the calendar and ticks the routine, with the routes it has', async ({ browser, page, app }) => {
  const { phone, context } = await connect(browser, page, app);
  const refused: string[] = [];
  phone.on('response', (response) => response.status() >= 400 && refused.push(`${response.request().method()} ${response.url()}`));
  await phone.goto(new URL('/today', phone.url()).href);
  await phone.getByRole('checkbox', { name: 'Walk' }).tap();
  const note = `Daily/${new Date().toLocaleDateString('sv')}.md`;
  await expect.poll(() => app.read(note).catch(() => '')).toContain('- [x] 07:00 Walk\n');
  await phone.getByRole('link', { name: 'Open the calendar' }).tap();
  await expect(phone.getByRole('checkbox', { name: 'Done: Walk' })).toBeChecked();
  await phone.getByRole('button', { name: /^Event: Call Ana/ }).tap();
  const form = phone.getByRole('dialog', { name: 'Change the event' });
  await expect(form.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await form.getByLabel('Place').fill('Office');
  await form.getByRole('button', { name: 'Save' }).tap();
  await expect.poll(() => app.read('Daily/Events/Call Ana.md')).toContain('place: Office');
  expect(refused).toEqual([]);
  await context.close();
});
