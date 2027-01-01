import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
async function type(page: Page, text: string): Promise<void> {
  await panel(page).getByRole('textbox').fill(text);
  await page.keyboard.press('Enter');
}

declare global {
  interface Window {
    wrote: { do: string; events?: { title: string }[]; ids?: string[] }[];
  }
}

test('a job in the browser asks, goes on, writes its dates down, and can be taken back', async ({ page }) => {
  const jobs: Record<string, string>[] = [];
  await page.addInitScript(() => {
    window.wrote = [];
    const calendar = {
      postMessage: async (order: Window['wrote'][number]) => {
        if (order.do === 'read') return { events: [{ title: 'Dentist', day: '2027-01-05', start: 540 }] };
        window.wrote.push(order);
        return { ids: order.events?.map(({ title }) => title) ?? [], problem: null };
      },
    };
    Object.assign(window, { webkit: { messageHandlers: { atlasCalendar: calendar } } });
  });
  const lines = (...events: object[]) => ({ contentType: 'application/x-ndjson', body: events.map((event) => `${JSON.stringify(event)}\n`).join('') });
  await page.route('**/api/talk', (route) => (route.request().method() === 'POST' ? route.fulfill(lines({ type: 'text', text: '{"do":"job","on":"web","hard":true}\n' }, { type: 'end' })) : route.continue()));
  await page.route('**/api/talk/job', (route) => {
    jobs.push(route.request().postDataJSON() as Record<string, string>);
    const isFirst = jobs.length === 1;
    const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    return route.fulfill(
      lines(
        { type: 'step', text: 'Opening example.com' },
        isFirst
          ? { type: 'done', answer: 'Your course page wants a sign-in.', question: 'Can you sign in there?', page: 'https://example.com/in', payments: [], events: [] }
          : { type: 'done', answer: 'I went through the syllabus.', question: '', page: '', payments: [], events: ['Essay', 'Midterm'].map((title) => ({ title, day, start: 600, length: null, place: null })) },
      ),
    );
  });

  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Go through my syllabus and put my assignments into my calendar');
  await expect(panel(page)).toContainText('Can you sign in there?');
  expect(jobs[0]).toMatchObject({ on: 'web', hard: true, yes: false, said: 'Go through my syllabus and put my assignments into my calendar', before: '', calendar: '2027-01-05 9 am Dentist' });

  await type(page, "I'm signed in");
  await expect(panel(page)).toContainText('I went through the syllabus. 2 dates are in your calendar.');
  expect(jobs[1]!.soFar).toContain('Page: https://example.com/in');
  expect(await page.evaluate(() => window.wrote)).toMatchObject([{ do: 'add', events: [{ title: 'Essay' }, { title: 'Midterm' }] }]);

  await type(page, 'undo that');
  await expect(panel(page)).toContainText('Taken back.');
  expect(await page.evaluate(() => window.wrote.at(-1))).toEqual({ do: 'remove', ids: ['Essay', 'Midterm'] });
});

test('a job can be stopped', async ({ page }) => {
  await page.route('**/api/talk', (route) => (route.request().method() === 'POST' ? route.fulfill({ contentType: 'application/x-ndjson', body: '{"type":"text","text":"{\\"do\\":\\"job\\"}\\n"}\n{"type":"end"}\n' }) : route.continue()));
  await page.route('**/api/talk/job', () => {});
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Look through my course page for anything new');
  await expect(panel(page).getByRole('button', { name: 'Stop the job' })).toBeVisible();
  await type(page, 'stop');
  await expect(panel(page)).toContainText('Stopped.');
  await expect(panel(page).getByRole('button', { name: 'Stop the job' })).toBeHidden();
});

test('files that a job changed can be taken back', async ({ page }) => {
  let back = '';
  await page.route('**/api/talk', (route) => (route.request().method() === 'POST' ? route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'text', text: '{"do":"job","on":"mac","hard":false}\n' })}\n{"type":"end"}\n` }) : route.continue()));
  await page.route('**/api/talk/job', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ on: 'mac', hard: false });
    return route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'done', answer: 'Your essay is fixed.', question: '', page: '', payments: [], events: [], undo: 'abc' })}\n` });
  });
  await page.route('**/api/talk/job/undo', (route) => {
    back = (route.request().postDataJSON() as { id: string }).id;
    return route.fulfill({ json: { failed: [] } });
  });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Fix the grammar in my essay');
  await expect(panel(page)).toContainText('Your essay is fixed.');
  await expect(panel(page)).toContainText('Changes on your Mac');
  await type(page, 'undo that');
  await expect(panel(page)).toContainText('Taken back.');
  expect(back).toBe('abc');
});

test('research becomes a note with its sources, and can be taken back', async ({ page, app }) => {
  const report = { title: 'City bikes', text: 'The light one is the best.', sources: [{ title: 'A test', url: 'https://example.com/test' }], day: '2027-01-05' };
  await page.route('**/api/talk/job', (route) => route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'done', answer: 'Take the light one.', question: '', page: '', payments: [], events: [], report })}\n` }));
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Research the best bikes for the city');
  await expect(panel(page)).toContainText('Take the light one.');
  await expect.poll(() => app.read('Research/City bikes.md').catch(() => '')).toContain('1. [A test](https://example.com/test)');
  await type(page, 'undo that');
  await expect(panel(page)).toContainText('Taken back.');
  await expect.poll(() => app.read('Research/City bikes.md').catch(() => 'gone')).toBe('gone');
});
