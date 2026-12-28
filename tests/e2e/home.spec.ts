import type { Page } from '@playwright/test';
import { toDay } from '../../shared/dates.ts';
import { expect, test } from './fixtures.ts';

const TODAY = toDay(new Date());
test.use({
  vault: {
    'Strategy/Pricing.md': 'Three plans.',
    'Daily/Events/Standup.md': `---\ntype: event\ndate: ${TODAY}\nstart: "10:30"\n---\n`,
    'Daily/Routines/Day.md': '---\ntype: routine\n---\n\n## Steps\n\n- 08:30 Run (15 min)\n- 08:50 Cold shower\n- 21:00 Write\n',
  },
});

const views = (page: Page) => page.getByRole('navigation', { name: 'Views' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
const main = (page: Page) => page.getByRole('main');
const talk = (page: Page) => main(page).getByRole('button', { name: /^Talk to Atlas/ });

test('home shows the step that is due, to tick, and what comes next', async ({ page, app }) => {
  await page.clock.install({ time: new Date(`${TODAY}T08:45:00`) });
  await page.goto('/');
  await expect(main(page)).toContainText('Next: Cold shower at 08:50');
  await main(page).getByRole('checkbox', { name: 'Run' }).click();
  await expect.poll(() => app.read(`Daily/${TODAY}.md`).catch(() => '')).toContain('- [x] 08:30 Run');
  await expect(main(page).getByRole('checkbox')).toHaveCount(0);
  // It follows the clock without being asked.
  await page.clock.runFor(6 * 60_000);
  await expect(main(page).getByRole('checkbox', { name: 'Cold shower' })).toBeVisible();
  await expect(main(page)).toContainText('Next: Standup at 10:30');
});

test('a conversation from the brain gets the whole window, and gives it back', async ({ page }) => {
  await page.goto('/');
  await talk(page).click();
  await expect(panel(page).getByRole('textbox')).toBeFocused();
  await expect(views(page)).toBeHidden();
  await expect(page.getByLabel('Find a note')).toBeHidden();
  const width = page.viewportSize()!.width;
  await expect.poll(async () => (await page.locator('canvas').boundingBox())!.width).toBe(width);

  await panel(page).getByRole('textbox').fill('Remind me to call Ana tomorrow');
  await page.keyboard.press('Enter');
  const saved = panel(page).getByRole('list', { name: 'Saved' });
  await expect(saved).toContainText('Call Ana');
  await panel(page).getByRole('button', { name: 'Undo' }).click();
  await expect(panel(page)).toContainText('Taken back');

  // Only the last exchange stands there.
  await panel(page).getByRole('textbox').fill("What's next?");
  await page.keyboard.press('Enter');
  await expect(panel(page)).toContainText('Next is');
  await expect(panel(page)).not.toContainText('Call Ana');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(views(page)).toBeVisible();
  await expect(talk(page)).toBeFocused();
});

test('opening another view goes on in the small panel', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+.');
  await panel(page).getByRole('textbox').fill('Open my calendar');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/calendar/);
  await expect(views(page)).toBeVisible();
  await expect(panel(page)).toContainText('Open my calendar');
  expect((await panel(page).boundingBox())!.width).toBeLessThan(400);
});

test('rare views wait behind More, which remembers and shows where one is', async ({ page }) => {
  await page.goto('/');
  const more = views(page).getByRole('button', { name: 'More' });
  const skills = views(page).getByRole('link', { name: 'Skills' });
  await expect(skills).toBeHidden();
  await more.click();
  await expect(skills).toBeVisible();
  await page.reload();
  await expect(skills).toBeVisible();
  await more.click();
  await page.reload();
  await expect(skills).toBeHidden();
  // The shortcuts and the addresses stay.
  await page.keyboard.press('Alt+5');
  await expect(page).toHaveURL(/\/skills/);
  await expect(skills).toHaveAttribute('aria-current', 'page');
});
