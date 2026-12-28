import nodePath from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const VIEWS = ['/', '/company', '/today', '/calendar', '/calendar/day', '/calendar/week', '/calendar/month', '/calendar/routine', '/tidy', '/subscriptions', '/defects', '/settings/reminders', '/settings/talk', '/settings/phone', '/settings/sources', '/ask', '/ask/week/marketing', '/ask/fill', '/skills', '/review', '/search?q=clock', '/settings', '/settings/plugins', '/note/Strategy/Price%20per%20town.md'];

test.use({ vault: 'demo', viewport: { width: 390, height: 800 } });

/** Every control can be named, and the page is not wider than the screen. */
async function check(page: Page, view: string): Promise<void> {
  const found = await page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role=button], [role=tab]')].filter((control) => control.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }));
    const nameless = controls.filter((control) => {
      const labels = 'labels' in control ? (control.labels as NodeList | null) : null;
      return !(control.ariaLabel || control.getAttribute('aria-labelledby') || control.title || control.innerText.trim() || labels?.length);
    });
    return { controls: controls.length, nameless: nameless.map((control) => control.outerHTML.slice(0, 200)), wide: document.documentElement.scrollWidth - innerWidth };
  });
  expect(found.controls, view).toBeGreaterThan(2);
  expect(found.nameless, view).toEqual([]);
  expect(found.wide, view).toBeLessThanOrEqual(0);
}

test('every control has a name on a phone, where some lose their text, and nothing runs off the side', async ({ page }) => {
  for (const view of VIEWS) {
    await page.goto(view);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await check(page, view);
  }
});

test('the conversation has names and fits too', async ({ page }) => {
  await page.goto('/company');
  await page.getByRole('button', { name: 'Talk to Atlas' }).click();
  await page.getByRole('dialog', { name: 'Talk to Atlas' }).getByRole('textbox').fill('What is on tomorrow?');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log')).toContainText('Tomorrow');
  await check(page, 'talk');
});

test.describe('with several workspaces', () => {
  test.use({ listed: true, vault: { 'Sales/Pipeline.md': 'x', '.atlas/settings.json': '{"name":"A company with a name that is much too long for a phone"}' } });

  test('the list, the window for a new one and its set-up have names and fit too', async ({ page, app }) => {
    const { id } = await app.workspaces.add({ name: 'Another name that goes on for quite a while', kind: 'personal', folder: nodePath.join(app.aside, 'Private') });
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'All workspaces' })).toBeVisible();
    await check(page, 'settings');
    await page.getByRole('button', { name: 'Open the menu' }).click();
    await page.getByRole('button', { name: /^A company.*Business$/ }).click();
    await check(page, 'menu');
    await page.getByRole('menuitem', { name: 'Add a workspace' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check(page, 'add');
    await page.keyboard.press('Escape');
    await app.workspaces.switchTo(id, app.workspaces.ctx);
    await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
    await check(page, 'set-up');
  });
});
