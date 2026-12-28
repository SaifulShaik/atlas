import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/** Atlas must cost nothing while nobody uses it. These tests run with motion on and a clock they move themselves. */
test.use({
  vault: {
    'Strategy/Pricing.md': 'Three plans. See [[Pipeline]] and [[Roadmap]].\n',
    'Sales/Pipeline.md': 'Who may buy soon.',
    'Product/Roadmap.md': 'What comes next.',
  },
});

/** Opens a page with a brain and counts what it asks for and draws. */
async function open(page: Page, path: string): Promise<void> {
  await page.clock.install();
  await page.goto(path);
  await page.locator('canvas').waitFor();
  await page.evaluate(() => {
    const counts = Object.assign(window, { asked: 0, drawn: 0 });
    const ask = window.requestAnimationFrame;
    window.requestAnimationFrame = (run) => (counts.asked++, ask.call(window, run));
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...all) {
      counts.drawn++;
      draw.apply(this, all);
    };
  });
}

/** Frames asked for and calls that draw, while so many seconds pass. */
async function during(page: Page, seconds: number): Promise<{ asked: number; drawn: number }> {
  await page.evaluate(() => Object.assign(window, { asked: 0, drawn: 0 }));
  await page.clock.runFor(seconds * 1000);
  return page.evaluate(() => {
    const { asked, drawn } = window as unknown as { asked: number; drawn: number };
    return { asked, drawn };
  });
}

const NOTHING = { asked: 0, drawn: 0 };

/** A browser under test never hides a page by itself. */
const setHidden = (page: Page, hidden: boolean): Promise<void> =>
  page.evaluate((away) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: away });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: away ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test('the brain turns for a while, at most 30 times a second, and then rests until someone touches it', async ({ page }) => {
  await open(page, '/');
  await during(page, 3);
  const turning = await during(page, 5);
  expect(turning.asked).toBeGreaterThan(50);
  expect(turning.asked).toBeLessThan(170);
  await during(page, 25);
  expect(await during(page, 60)).toEqual(NOTHING);

  const brain = page.getByRole('application');
  await brain.focus();
  await page.keyboard.press('ArrowLeft');
  expect((await during(page, 1)).drawn).toBeGreaterThan(0);
  await during(page, 40);
  expect(await during(page, 60)).toEqual(NOTHING);
});

test('the brain turns as soon as that is switched on, and never while it is off', async ({ page, app }) => {
  await app.ctx.settings.update({ brain: { spin: false } });
  await open(page, '/');
  await during(page, 3);
  expect(await during(page, 30)).toEqual(NOTHING);
  await page.getByRole('button', { name: 'Brain options' }).click();
  await page.getByRole('menuitemradio', { name: 'Turn by itself' }).click();
  await expect.poll(async () => (await during(page, 1)).drawn).toBeGreaterThan(20);
});

test('the brain of the company rests at once', async ({ page }) => {
  await open(page, '/company');
  await during(page, 3);
  expect(await during(page, 60)).toEqual(NOTHING);
});

test.describe('with something wrong', () => {
  test.use({ vault: { 'Sales/Defects/Slow.md': '---\ntype: defect\nseverity: 3\n---\n', 'Sales/Server.md': '---\ntype: subscription\nnext: 2026-01-31\nevery: month\n---\n' } });

  test('a red brain rests as well', async ({ page, app }) => {
    await app.ctx.settings.update({ brain: { spin: false } });
    await open(page, '/');
    await expect(page.getByRole('application')).toHaveAttribute('data-red', /./);
    await during(page, 3);
    expect(await during(page, 60)).toEqual(NOTHING);
  });
});

test('a hidden page draws nothing, also when notes change, and goes on when it is shown', async ({ page, app }) => {
  await open(page, '/');
  await during(page, 2);
  await setHidden(page, true);
  await expect.poll(() => app.ctx.events.watched).toBe(false);
  await app.ctx.notebook.create('Sales/Acme Foods.md', 'A customer. [[Pipeline]]');
  await expect(page.getByRole('application', { name: /^Brain with 4 notes/ })).toBeAttached();
  expect(await during(page, 10)).toEqual(NOTHING);
  await setHidden(page, false);
  await expect.poll(() => app.ctx.events.watched).toBe(true);
  expect((await during(page, 1)).drawn).toBeGreaterThan(0);
});

test('the brain rests while someone works in another window', async ({ page }) => {
  await open(page, '/');
  await during(page, 2);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  // It comes to a soft stop.
  await during(page, 6);
  expect(await during(page, 10)).toEqual(NOTHING);
});

test('the calendar looks at the clock once a minute, and not at all while it is hidden', async ({ page }) => {
  await page.clock.install();
  await page.goto('/calendar/day');
  const line = page.locator('[data-now]');
  await line.waitFor();
  await page.evaluate(() => {
    const counts = Object.assign(window, { asked: 0, drawn: 0, moved: 0 });
    const ask = window.requestAnimationFrame;
    window.requestAnimationFrame = (run) => (counts.asked++, ask.call(window, run));
    new MutationObserver((all) => (counts.moved += all.length)).observe(document.querySelector('[data-now]')!, { attributes: true });
  });
  const moved = (): Promise<number> => page.evaluate(() => (window as unknown as { moved: number }).moved);
  expect(await during(page, 300)).toEqual(NOTHING);
  expect(await moved()).toBeGreaterThanOrEqual(4);
  expect(await moved()).toBeLessThanOrEqual(5);
  await setHidden(page, true);
  const before = await moved();
  await during(page, 600);
  expect(await moved()).toBe(before);
  await setHidden(page, false);
  await expect.poll(moved).toBe(before + 1);
});

test('leaving the brain gives everything back', async ({ page }) => {
  await open(page, '/');
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    Object.assign(window, { left: { canvas, context: canvas.getContext('webgl2') } });
  });
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: /^Today/ }).click();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  const left = await page.evaluate(() => {
    const { canvas, context } = (window as unknown as { left: { canvas: HTMLCanvasElement; context: WebGL2RenderingContext } }).left;
    return { width: canvas.width, lost: context.isContextLost() };
  });
  expect(left).toEqual({ width: 0, lost: true });
  expect(await during(page, 30)).toEqual(NOTHING);
});

test('views without a brain load no part of it', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  // The brain's own files, the 3D library, the skills, and what turns Markdown into pages.
  const heavy = /three|BrainCanvas|MiniBrain|brain\/(?!data|types)|dots|worker|markdown-it|\/Markdown|api\/(?:skills|claude)/;
  const loaded = (): string[] => asked.filter((path) => heavy.test(path));
  for (const path of ['/today', '/calendar', '/calendar/routine', '/tidy', '/subscriptions', '/defects', '/settings']) {
    await page.goto(path);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
  }
  expect(loaded()).toEqual([]);

  await page.evaluate(() => localStorage.setItem('atlas:side-panel', 'false'));
  await page.goto('/note/Sales/Pipeline.md');
  await page.getByText('Who may buy soon.').waitFor();
  expect(loaded().filter((path) => !/Markdown|markdown/.test(path))).toEqual([]);
  await page.getByRole('button', { name: 'Show the side panel' }).click();
  await expect(page.getByRole('button', { name: /^Show "Pipeline" in the brain/ }).locator('canvas')).toBeVisible();
  // The small one is a still picture without the 3D library.
  expect(loaded().some((path) => /MiniBrain/.test(path))).toBe(true);
  expect(loaded().filter((path) => /three|BrainCanvas/.test(path))).toEqual([]);
});

test('a page can be dropped only when nothing would be lost', async ({ page }) => {
  const mayGo = (): Promise<boolean> => page.evaluate(() => dispatchEvent(new Event('atlas:let-go', { cancelable: true })));
  await page.goto('/today');
  const task = page.getByLabel('Add a task');
  await task.waitFor();
  expect(await mayGo()).toBe(true);
  await task.fill('Call Ana');
  expect(await mayGo()).toBe(false);

  await page.goto('/note/Sales/Pipeline.md');
  await page.getByText('Who may buy soon.').click();
  expect(await mayGo()).toBe(true);
  await page.route('**/api/notes/**', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await page.keyboard.type('More. ');
  expect(await mayGo()).toBe(false);
  await expect(page.getByText(/^Not saved:/)).toBeVisible();
  expect(await mayGo()).toBe(false);
});

test('a conversation that is open but silent asks for nothing, and a closed one is not even loaded', async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', (request) => loaded.push(request.url()));
  await page.clock.install();
  await page.goto('/today');
  await expect(page.getByRole('main')).toBeVisible();
  expect(loaded.filter((url) => url.includes('/features/talk/') || url.includes('/api/talk'))).toEqual([]);
  await page.keyboard.press('ControlOrMeta+.');
  await expect(page.getByRole('dialog', { name: 'Talk to Atlas' }).getByRole('textbox')).toBeVisible();
  await page.evaluate(() => {
    const counts = Object.assign(window, { asked: 0, drawn: 0 });
    const ask = window.requestAnimationFrame;
    window.requestAnimationFrame = (run) => (counts.asked++, ask.call(window, run));
  });
  const before = loaded.length;
  expect(await during(page, 30)).toEqual(NOTHING);
  expect(loaded.slice(before).filter((url) => url.includes('/api/talk'))).toEqual([]);
});

/** Says how the conversation goes, the way the voice of the Mac app does. */
const setMood = (page: Page, state: string, level = 0): Promise<void> =>
  page.evaluate(
    async ([state, level]) => {
      const detail = (more: object) => new CustomEvent('atlas:voice', { detail: more });
      dispatchEvent(detail({ kind: 'state', state }));
      if (level) dispatchEvent(detail({ kind: 'level', level }));
    },
    [state, level] as const,
  );

/** A Mac app that only pretends, so that there is a voice. */
async function pretendVoice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const atlasVoice = { postMessage: async ({ do: what }: { do: string }) => (what === 'status' ? { mic: 'yes', lack: null, language: 'English', wake: null } : { problem: null }) };
    Object.assign(window, { webkit: { messageHandlers: { atlasVoice } } });
  });
}

test('the brain moves with a conversation, at most 30 times a second, and draws nothing two seconds after it', async ({ page }) => {
  await pretendVoice(page);
  await open(page, '/');
  await during(page, 40);
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible();

  await setMood(page, 'listening');
  await during(page, 3);
  // Nobody speaks, so nothing moves.
  expect(await during(page, 30)).toEqual(NOTHING);
  for (const state of ['listening', 'thinking', 'speaking']) {
    await setMood(page, state, 0.9);
    const moved = await during(page, 1);
    expect(moved.drawn, state).toBeGreaterThan(10);
    expect(moved.asked, state).toBeLessThanOrEqual(34);
  }
  await setMood(page, 'thinking');
  expect((await during(page, 20)).drawn).toBeGreaterThan(300);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Talk to Atlas' })).toBeHidden();
  await during(page, 2);
  expect(await during(page, 60)).toEqual(NOTHING);
});

test('something that was saved is shown once, and then the brain rests', async ({ page }) => {
  await open(page, '/');
  await during(page, 40);
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('textbox', { name: 'What is on your mind?' }).fill('Remind me to call Ana tomorrow');
  await during(page, 3);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log')).toContainText("There's a task for tomorrow.");
  expect((await during(page, 1)).drawn).toBeGreaterThan(20);
  await during(page, 2);
  expect(await during(page, 60)).toEqual(NOTHING);
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a conversation only changes how bright the brain is', async ({ page }) => {
    await pretendVoice(page);
    await open(page, '/');
    await page.keyboard.press('ControlOrMeta+.');
    await page.getByRole('button', { name: 'Talk out loud' }).click();
    await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible();
    await during(page, 3);
    for (const state of ['listening', 'thinking', 'speaking']) {
      await setMood(page, state, 0.9);
      const { asked, drawn } = await during(page, 5);
      expect(drawn, state).toBeGreaterThan(0);
      expect(asked, state).toBeLessThanOrEqual(3);
    }
  });
});
