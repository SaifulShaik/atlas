import * as fs from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { ATTACKS } from '../helpers/attacks.ts';
import { expect, test } from './fixtures.ts';

const ACME = `---
status: active # ask again in May
---
Acme runs **forty shops** and orders by phone.

## Next

- [ ] Call Ana due:2020-01-31
- [ ] Send the offer

The end.
`;

test.use({
  vault: {
    'Sales/Acme.md': ACME,
    'Sales/Pipeline.md': 'We talk to [[Acme]] and [[Acme|the bakery]].\n\nSee [[Price sheet]].\n',
    'People/Ana.md': 'Runs [[Acme]].\n',
  },
});

const text = (page: Page) => page.locator('.cm-content');
const state = (page: Page) => page.locator('[data-state]');
const open = async (page: Page, path = 'Sales/Acme'): Promise<void> => {
  await page.goto(`/note/${path}.md`);
  await text(page).waitFor();
};

test('typing ends up in the file and changes nothing else', async ({ page, app }) => {
  await open(page);
  await page.getByText('The end.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Almost.');
  await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('The end.', 'The end. Almost.'));
  await expect(state(page)).toHaveText('Saved');
});

test('marks show only around the cursor', async ({ page }) => {
  await open(page);
  await expect(text(page)).toContainText('Acme runs forty shops and');
  await page.getByText('forty shops').click();
  await expect(text(page)).toContainText('Acme runs **forty shops** and');
  await page.getByText('The end.').click();
  await expect(text(page)).toContainText('Acme runs forty shops and');
});

test('a task can be ticked while editing and on the finished page', async ({ page, app }) => {
  await open(page);
  await page.getByRole('checkbox', { name: /Call Ana/ }).click();
  await expect.poll(() => app.read('Sales/Acme.md')).toMatch(/- \[x\] Call Ana due:2020-01-31 done:\d{4}-\d{2}-\d{2}\n- \[ \] Send the offer/);
  await page.getByRole('button', { name: 'Read the note' }).click();
  await page.getByRole('checkbox', { name: /Send the offer/ }).click();
  await expect.poll(() => app.read('Sales/Acme.md')).toMatch(/- \[x\] Send the offer done:/);
  await expect(page.getByRole('checkbox', { name: /Send the offer/ })).toBeChecked();
});

test('a new name renames the file, and links follow', async ({ page, app }) => {
  await open(page);
  const name = page.getByRole('textbox', { name: 'Name of the note' });
  await name.fill('Acme: Bakery');
  await expect(page.getByRole('alert')).toHaveText('A name cannot contain :');
  await name.fill('Acme Bakery');
  await name.press('Enter');
  await expect(page).toHaveURL(/Acme%20Bakery\.md$/);
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Acme Bakery');
  expect(await app.read('Sales/Pipeline.md')).toContain('We talk to [[Acme Bakery]] and [[Acme Bakery|the bakery]].');
  // The cursor is in the text now, and the note still saves under its new name.
  await page.keyboard.type('Hello. ');
  await expect.poll(() => app.read('Sales/Acme Bakery.md')).toContain('\nHello. Acme runs');
});

test('links open notes, and missing ones can be created', async ({ page, app }) => {
  await open(page, 'Sales/Pipeline');
  await page.locator('.cm-link', { hasText: 'the bakery' }).click();
  await expect(page).toHaveURL(/Sales\/Acme\.md$/);
  await page.goBack();
  await page.locator('.cm-link', { hasText: 'Price sheet' }).click();
  await page.getByRole('button', { name: 'Create it' }).click();
  await expect(page).toHaveURL(/Sales\/Price%20sheet\.md$/);
  expect(await app.read('Sales/Price sheet.md')).toBe('');
});

test.describe('when another app changes the file too', () => {
  test('its text appears, and the cursor stays', async ({ page, app }) => {
    await open(page);
    await page.getByText('The end.').click();
    await page.keyboard.press('End');
    await fs.writeFile(`${app.dir}/Sales/Acme.md`, ACME.replace('forty', 'fifty'));
    await expect(text(page)).toContainText('fifty shops');
    await page.keyboard.type(' Still here.');
    await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('forty', 'fifty').replace('The end.', 'The end. Still here.'));
  });

  test('changes in different places are both kept', async ({ page, app }) => {
    await open(page);
    await page.getByText('The end.').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Mine.');
    await fs.writeFile(`${app.dir}/Sales/Acme.md`, ACME.replace('forty', 'fifty'));
    await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('forty', 'fifty').replace('The end.', 'The end. Mine.'));
  });

  for (const [button, mine, copy] of [
    ['Keep mine', true, false],
    ['Use the other version', false, false],
    ['Keep both', false, true],
  ] as const) {
    test(`the same line changed twice: ${button}`, async ({ page, app }) => {
      const ours = ACME.replace('The end.', 'The end, mine.');
      const theirs = ACME.replace('The end.', 'The end, theirs.');
      await open(page);
      // The other app is faster than the news about it.
      await page.route('**/api/events*', (route) => route.abort());
      await page.reload();
      await text(page).waitFor();
      await fs.writeFile(`${app.dir}/Sales/Acme.md`, theirs);
      await page.getByText('The end.').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
      await page.keyboard.type(', mine.');
      const conflict = page.getByRole('region', { name: 'Two versions of this note' });
      await expect(conflict).toContainText('The end, mine.');
      await expect(conflict).toContainText('The end, theirs.');
      expect(await app.read('Sales/Acme.md')).toBe(theirs);
      await conflict.getByRole('button', { name: button }).click();
      await expect(text(page)).toContainText(mine ? 'The end, mine.' : 'The end, theirs.');
      await expect.poll(() => app.read('Sales/Acme.md')).toBe(mine ? ours : theirs);
      if (copy) expect(await app.read('Sales/Acme (my version).md')).toBe(ours);
    });
  }
});

test('two brackets list the notes, and the last choice makes a new one', async ({ page, app }) => {
  await open(page, 'People/Ana');
  await text(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('Ask [[pipe');
  await expect(page.getByRole('option').first()).toContainText('Pipeline');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' and [[Offer');
  await expect(page.getByRole('option', { name: /Create "Offer"/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type(' soon');
  await expect.poll(() => app.read('People/Ana.md')).toBe('Runs [[Acme]].\nAsk [[Pipeline]] and [[Offer]] soon');
  expect(await app.read('People/Offer.md')).toBe('');
});

test('the insert menu and words for days', async ({ page, app }) => {
  await open(page, 'People/Ana');
  await text(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('/task');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ring due:2030-01-0');
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Write due:tomorrow');
  await expect(page.getByRole('option', { name: /Tomorrow/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(() => app.read('People/Ana.md')).toMatch(/^Runs \[\[Acme\]\]\.\n- \[ \] Ring due:2030-01-07\n- \[ \] Write due:\d{4}-\d{2}-\d{2}$/);
});

test('a pasted picture is stored and shown', async ({ page, app }) => {
  await open(page, 'People/Ana');
  await text(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await text(page).evaluate((element) => {
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (letter) => letter.charCodeAt(0));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => app.read('People/Ana.md')).toBe('Runs [[Acme]].\n![[Ana.png]]');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.getByRole('img', { name: 'Ana.png' }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
});

test('properties change one value and leave the rest of the file alone', async ({ page, app }) => {
  await open(page);
  const status = page.getByRole('textbox', { name: 'status' });
  await status.fill('won');
  await status.press('Enter');
  await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('active', 'won'));
  // The day that is there gives way to the new one.
  await page.getByRole('button', { name: 'Add a property' }).click();
  await page.keyboard.type('due');
  await page.keyboard.press('Enter');
  for (const day of ['2027-01-14', '2027-02-01']) {
    await page.getByRole('textbox', { name: 'due' }).click();
    await page.waitForTimeout(100);
    await page.keyboard.type(day);
    await page.keyboard.press('Tab');
  }
  await page.getByRole('button', { name: 'Add a property' }).click();
  await page.keyboard.type('seats');
  await page.keyboard.press('Enter');
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect.poll(() => app.read('Sales/Acme.md')).toMatch(/^---\nstatus: won # ask again in May\ndue: 2027-02-01\nseats: "?12"?\n---\nAcme runs/);
});

test.describe('broken properties', () => {
  const broken = '---\nstatus: [open\n---\nText.\n';
  test.use({ vault: { 'Note.md': broken } });
  test('can be repaired by hand', async ({ page, app }) => {
    await open(page, 'Note');
    await expect(page.getByText('Atlas cannot read these properties.')).toBeVisible();
    await page.getByRole('textbox', { name: 'Properties as text' }).fill('status: open\n');
    await expect.poll(() => app.read('Note.md')).toBe('---\nstatus: open\n---\nText.\n');
    await page.getByRole('button', { name: 'Show as rows' }).click();
    await expect(page.getByRole('textbox', { name: 'status' })).toHaveValue('open');
  });
});

test('the finished page opens and closes with the keyboard', async ({ page }) => {
  await open(page);
  await page.getByText('The end.').click();
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('heading', { name: 'Next', level: 2 })).toBeVisible();
  await expect(text(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+e');
  await expect(text(page)).toBeFocused();
});

test('resting on a link shows the start of the note', async ({ page }) => {
  await open(page, 'People/Ana');
  await text(page).getByText('Acme').hover();
  const card = page.getByRole('tooltip').filter({ hasText: 'forty shops' });
  await expect(card).toContainText('Sales');
  await card.hover();
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0);
});

test('a selection becomes a note, and a link takes its place', async ({ page, app }) => {
  await open(page);
  await page.getByText('The end.').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('ControlOrMeta+Shift+p');
  await page.keyboard.type('selection into');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Ending');
  await page.keyboard.press('Enter');
  await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('The end.', '[[Ending]]'));
  expect(await app.read('Sales/Ending.md')).toBe('The end.\n');
});

test.describe('the side panel', () => {
  test.use({ vault: { 'Acme.md': '# One\n', 'Linked.md': 'A visit to [[Acme]] today.\n', 'Plain.md': 'Acme pays late.\n' } });
  test('shows links and turns a mention into one', async ({ page, app }) => {
    await open(page, 'Acme');
    const panel = page.getByRole('complementary', { name: 'About this note' });
    await expect(panel).toContainText('A visit to Acme today.');
    await panel.getByRole('button', { name: /Link it/ }).click();
    await expect.poll(() => app.read('Plain.md')).toBe('[[Acme]] pays late.\n');
  });
});

test('text that cannot be saved survives a reload', async ({ page, app }) => {
  await open(page);
  await page.route('**/api/notes/**', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await page.getByText('The end.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Precious.');
  await expect(page.getByRole('alert')).toContainText('Not saved: Atlas is not running');
  expect(await app.read('Sales/Acme.md')).toBe(ACME);
  await page.unroute('**/api/notes/**');
  await page.reload();
  await expect(text(page)).toContainText('The end. Precious.');
  await expect.poll(() => app.read('Sales/Acme.md')).toBe(ACME.replace('The end.', 'The end. Precious.'));
});

test('hostile text does nothing', async ({ page, app }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(app.url)) outside.push(request.url());
  });
  await fs.writeFile(`${app.dir}/Sales/Hostile.md`, ATTACKS.filter((attack) => !attack.startsWith('---')).join('\n\n'));
  // One note per attack as well: a broken one must not hide those after it.
  await Promise.all(ATTACKS.map((attack, i) => fs.writeFile(`${app.dir}/Sales/Attack ${i}.md`, attack)));
  const check = (): Promise<string[]> =>
    page.evaluate(() => {
      const bad: string[] = [];
      if ('hacked' in window) bad.push('a script ran');
      for (const element of document.querySelectorAll('[data-page] *')) {
        const tag = element.tagName.toLowerCase();
        if (/^(?:script|style|iframe|frame|object|embed|link|meta|base|form|button|textarea|select|svg|math|template|noscript|body|html)$/.test(tag)) bad.push(`<${tag}>`);
        if (tag === 'input' && element.getAttribute('type') !== 'checkbox') bad.push('<input>');
        for (const { name, value } of element.attributes) {
          if (/^(?:on|style|srcdoc|srcset|formaction|id$|name$|contenteditable)/.test(name)) bad.push(`${tag} ${name}`);
          if (/^(?:href|src)$/.test(name) && !/^(?:https?:\/\/|\/|mailto:|tel:|data:image\/)/i.test(value)) bad.push(`${tag} ${name}=${value}`);
        }
      }
      return bad;
    });
  for (const view of ['editing', 'reading']) {
    await open(page, 'Sales/Hostile').catch(() => page.locator('[data-page]').waitFor());
    if (view === 'reading') await page.getByRole('button', { name: 'Read the note' }).click();
    expect(await check(), view).toEqual([]);
  }
  await page.evaluate(
    ([key, count]) => localStorage.setItem(key, JSON.stringify(Array.from({ length: count }, (_, i) => `Sales/Attack ${i}.md`))),
    [`atlas:${app.ctx.info.workspace}:reading`, ATTACKS.length] as const,
  );
  await page.reload();
  for (let i = 0; i < ATTACKS.length; i++) {
    await page.evaluate((address) => {
      history.pushState(null, '', address);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/note/Sales/Attack%20${i}.md`);
    await expect(page.getByRole('textbox', { name: 'Name of the note' })).toHaveValue(`Attack ${i}`);
    await page.locator('[data-page]').waitFor({ state: 'attached' });
    expect(await check(), ATTACKS[i]).toEqual([]);
  }
  expect(outside, 'requests to other servers').toEqual([]);
});

test('a note that opens late takes no focus from somebody who is elsewhere already', async ({ page }) => {
  let answer = (): void => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/notes/Sales/**', async (route) => {
    await waiting;
    await route.continue();
  });
  await page.goto('/note/Sales/Acme.md');
  // Without a key or a click, the way a screen reader moves.
  const place = page.getByRole('tree').getByRole('treeitem').first();
  await place.focus();
  answer();
  await expect(page.getByRole('textbox', { name: 'Text of the note' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(place).toBeFocused();
});
