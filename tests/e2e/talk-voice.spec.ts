import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

declare global {
  interface Window {
    orders: { do: string; text?: string; hints?: string[] }[];
    moves: { do: string; name?: string; windows?: { path: string; screen: string; side: string | null; isMain: boolean }[] }[];
    app: { why?: string; learned?: number; onlyPlugged?: boolean; mic: string; lack: string | null; wake: boolean | null; asks: string; screens: number };
  }
}

/** Puts a page into a Mac app that only pretends. It writes down every order and never hears anything by itself. */
async function inMacApp(page: Page, { mic = 'yes', lack = null as string | null, wake = null as boolean | null, asks = 'yes', screens = 2, why = undefined as string | undefined } = {}): Promise<void> {
  await page.addInitScript((app) => {
    window.orders = [];
    window.moves = [];
    window.app = app;
    const status = () => ({ mic: window.app.mic, lack: window.app.lack, wake: window.app.wake, onlyPlugged: window.app.onlyPlugged ?? true, why: window.app.why, learned: window.app.learned, language: 'English (Canada)' });
    const answers: Record<string, () => unknown> = {
      status,
      allow: () => {
        window.app.mic = window.app.asks;
        return status();
      },
      download: () => {
        window.app.lack = null;
        return { problem: null };
      },
      wake: () => {
        window.app.wake = !window.app.wake;
        return { problem: null };
      },
      tryWake: () => ({ problem: null }),
      learn: () => {
        window.app.learned = 1;
        return { done: true };
      },
      forget: () => {
        window.app.learned = 0;
        return {};
      },
      onlyPlugged: () => {
        window.app.onlyPlugged = !(window.app.onlyPlugged ?? true);
        return {};
      },
      voices: () => ({ voices: [{ id: 'a', name: 'Ana, Canada', isGood: false }, { id: 'b', name: 'Ben, Ireland', isGood: false }], voice: 'a' }),
      begin: () => {
        setTimeout(() => dispatchEvent(new CustomEvent('atlas:voice', { detail: { kind: 'state', state: 'listening' } })));
        return { problem: null };
      },
    };
    const atlasVoice = {
      postMessage: async (order: { do: string }) => {
        window.orders.push(order);
        return answers[order.do]?.() ?? {};
      },
    };
    const atlasWindows = {
      postMessage: async (order: { do: string; name?: string }) => {
        window.moves.push(order);
        return { apps: { apps: ['Calendar', 'Google Chrome', 'Notes', 'Safari'] }, visit: { name: order.name }, launch: { name: order.name }, chrome: { name: 'x' }, open: { isMissing: window.app.screens === 1 } }[order.do] ?? {};
      },
    };
    Object.assign(window, { webkit: { messageHandlers: { atlasVoice, atlasWindows } } });
  }, { mic, lack, wake, asks, screens, why });
}
const orders = (page: Page): Promise<string[]> => page.evaluate(() => window.orders.map((order) => order.do));
const spoken = (page: Page): Promise<string> => page.evaluate(() => window.orders.flatMap((order) => (order.do === 'say' ? order.text : [])).join(' '));
const moves = (page: Page) => page.evaluate(() => window.moves.filter((order) => order.do !== 'apps' && order.do !== 'restore'));
const type = async (page: Page, words: string): Promise<void> => {
  await panel(page).getByRole('textbox').fill(words);
  await page.keyboard.press('Enter');
};
const tell = (page: Page, detail: object): Promise<void> => page.evaluate((detail) => void dispatchEvent(new CustomEvent('atlas:voice', { detail })), detail);
const panel = (page: Page) => page.getByRole('dialog', { name: 'Talk to Atlas' });
const listening = (page: Page) => panel(page).getByRole('status').filter({ hasText: 'Listening' });

test('a browser says why it only takes typing', async ({ page }) => {
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toContainText('Talking out loud works in the Atlas app on a Mac.');
  await expect(page.getByRole('button', { name: 'Talk out loud' })).toBeHidden();
});

test('listens after a click, shows the words, answers out loud and can be interrupted', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked' });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toBeVisible();
  // Opening the conversation asks nobody for a microphone.
  expect(await orders(page)).toEqual([]);

  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  expect(await orders(page)).toEqual(['status', 'allow', 'begin']);
  expect((await page.evaluate(() => window.orders.at(-1)!.hints))!).toContain('Atlas');

  await tell(page, { kind: 'words', text: 'open my' });
  await expect(panel(page)).toContainText('open my');
  await tell(page, { kind: 'turn', text: 'Hey Atlas, open my calendar.' });
  await expect(page).toHaveURL(/\/calendar/);
  await expect.poll(() => spoken(page)).toContain('calendar');
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('rest');

  await tell(page, { kind: 'cut' });
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('hush');

  await tell(page, { kind: 'turn', text: "That's all." });
  await expect(panel(page)).toBeHidden();
  expect(await orders(page)).toContain('end');
});

test('talks at once the next time, and rests when somebody would rather type', async ({ page }) => {
  await inMacApp(page);
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await orders(page)).at(-1)).toBe('end');

  await page.keyboard.press('ControlOrMeta+.');
  await expect(listening(page)).toBeVisible();
  await tell(page, { kind: 'ended', why: 'silence' });
  await expect(listening(page)).toBeHidden();
  await expect(panel(page)).toBeVisible();

  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await page.getByRole('button', { name: 'Stop listening' }).click();
  await page.keyboard.press('Escape');
  const before = (await orders(page)).length;
  await page.keyboard.press('ControlOrMeta+.');
  await expect(panel(page)).toBeVisible();
  expect((await orders(page)).length).toBe(before);
});

test('says what is missing, and loads the speech model only after a click', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked', lack: 'model', asks: 'no' });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(panel(page).getByRole('alert')).toContainText("Apple's speech model for English (Canada)");
  expect(await orders(page)).toEqual(['status']);
  await page.getByRole('button', { name: "Load Apple's speech model" }).click();
  await expect(panel(page).getByRole('alert')).toBeHidden();
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('macOS does not let Atlas use the microphone');
  expect(await orders(page)).toEqual(['status', 'download', 'status', 'allow']);
});

test('the settings offer the voices of the Mac, and open no microphone', async ({ page }) => {
  await inMacApp(page, { mic: 'unasked' });
  await page.goto('/settings/talk');
  await expect(page.getByRole('main')).toContainText('Atlas understands English (Canada).');
  await page.getByLabel('The voice of Atlas').selectOption('Ben, Ireland');
  await expect.poll(async () => (await orders(page)).slice(-2)).toEqual(['choose', 'sample']);
  await page.getByRole('button', { name: 'Hear it' }).click();
  expect(await orders(page)).not.toContain('allow');
  expect(await orders(page)).not.toContain('begin');
});

test('"Hey Atlas" opens the conversation with what was said, and is only offered when the app can', async ({ page }) => {
  await inMacApp(page, { wake: false });
  await page.goto('/settings/talk');
  const wait = page.getByRole('switch', { name: /Hey Atlas/ });
  await expect(wait).not.toBeChecked();
  await expect(page.getByRole('main')).toContainText('about 15% of one processor core');
  const charging = page.getByRole('switch', { name: /Only while the Mac is charging/ });
  await expect(charging).toBeHidden();
  await wait.click();
  await expect(wait).toBeChecked();
  await expect(charging).toBeChecked();
  await charging.click();
  await expect(charging).not.toBeChecked();
  await page.evaluate(() => dispatchEvent(new CustomEvent('atlas:talk', { detail: 'open my calendar' })));
  await expect(listening(page)).toBeVisible();
  await expect(page).toHaveURL(/\/calendar$/);
  expect(await spoken(page)).toContain('calendar');
  await page.evaluate(() => Object.assign(window.app, { wake: null }));
  await page.goto('/company');
  await page.evaluate(() => dispatchEvent(new Event('atlas:talk')));
  await expect(panel(page)).toBeVisible();
});

test.describe('windows', () => {
  test('views open on the screens somebody names, and apps by their names', async ({ page }) => {
    await inMacApp(page);
    await page.goto('/company');
    expect(await page.evaluate(() => window.moves.map((order) => order.do))).toEqual(['restore']);
    await page.keyboard.press('ControlOrMeta+.');
    await type(page, 'Hey Atlas, open my calendar on my monitor');
    await expect(panel(page)).toContainText('Here is your calendar.');
    expect(await moves(page)).toEqual([{ do: 'open', workspace: expect.any(String), windows: [{ path: '/calendar', screen: 'monitor', side: null, isMain: false }] }]);
    await expect(page).toHaveURL(/\/company$/);

    await type(page, 'open today and the brain side by side');
    await expect(page).toHaveURL(/\/today$/);
    await expect.poll(async () => (await moves(page)).at(-1)!.windows).toEqual([
      { path: '/today', screen: 'here', side: 'split', isMain: true },
      { path: '/', screen: 'here', side: 'split', isMain: false },
    ]);

    await type(page, 'open Notes');
    await expect(panel(page)).toContainText('Notes is open.');
    expect((await moves(page)).at(-1)).toEqual({ do: 'launch', name: 'Notes' });
    await type(page, 'open chrome');
    await expect(panel(page)).toContainText('Google Chrome is open.');
    await type(page, 'search YouTube for bread');
    await expect(panel(page)).toContainText('Here is what YouTube finds.');
    expect((await moves(page)).at(-1)).toEqual({ do: 'visit', name: 'YouTube', words: 'bread' });
    await type(page, 'open Photoshop');
    await expect(panel(page)).toContainText("I can't find Photoshop on this Mac.");
    // The calendar of the Mac, the one of Atlas, and what is on today.
    await type(page, 'open up my calendar');
    await expect(panel(page)).toContainText(/Calendar is open\. .*(?:you have|is planned) .*Here is your calendar\./);
    expect((await moves(page)).at(-1)).toEqual({ do: 'launch', name: 'Calendar' });
    await expect(page).toHaveURL(/\/calendar/);
  });

  test('a setup is made with words, used with fewer, and can be taken back or removed', async ({ page, app }) => {
    await inMacApp(page, { screens: 1 });
    await page.goto('/company');
    await page.keyboard.press('ControlOrMeta+.');
    await type(page, 'When I say work time, open my calendar on the monitor and today here.');
    await expect(panel(page)).toContainText('From now on, just say "work time".');
    expect(await moves(page)).toEqual([]);
    expect(app.ctx.settings.value.talk.setups).toEqual([{ name: 'work time', say: 'open my calendar on the monitor and today here' }]);
    await type(page, 'Work time');
    await expect(panel(page)).toContainText('I only see one screen, so everything is on it.');
    await expect(page).toHaveURL(/\/today$/);
    expect((await moves(page)).at(-1)!.windows).toEqual([{ path: '/calendar', screen: 'monitor', side: null, isMain: false }]);
    await type(page, 'undo that');
    await expect(panel(page)).toContainText('Taken back');
    expect(app.ctx.settings.value.talk.setups).toEqual([]);

    await page.goto('/settings/talk');
    await page.getByLabel('When I say').fill('deep work');
    await page.getByLabel('Do this').fill('call Ana');
    await page.getByRole('button', { name: 'Add the setup' }).click();
    await expect(page.getByText('Begin with "open"')).toBeVisible();
    await page.getByLabel('Do this').fill('open my calendar and Safari');
    await page.getByRole('button', { name: 'Add the setup' }).click();
    await page.getByRole('button', { name: 'Remove deep work' }).click();
    await expect(page.getByRole('button', { name: 'Remove deep work' })).toBeHidden();
    expect(app.ctx.settings.value.talk.setups).toEqual([]);
  });

  test('a browser opens it here and says why', async ({ page }) => {
    await page.goto('/company');
    await page.keyboard.press('ControlOrMeta+.');
    await type(page, 'open my calendar on my monitor');
    await expect(panel(page)).toContainText('Windows of their own need the Atlas app on a Mac.');
    await expect(page).toHaveURL(/\/calendar$/);
  });

  test('a window with one view has no sidebar, and sends talking to the first window', async ({ page }) => {
    await inMacApp(page);
    await page.addInitScript(() => Object.assign(window, { atlasSideWindow: true }));
    await page.goto('/calendar');
    await expect(page.getByRole('button', { name: 'Show the sidebar' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+.');
    await expect.poll(() => moves(page)).toEqual([{ do: 'talk' }]);
    await expect(panel(page)).toBeHidden();
    expect(await page.evaluate(() => window.moves.some((order) => order.do === 'restore'))).toBe(false);
  });
});

test('"Hey Atlas" works on the brain, and the answer waits until the microphone is open', async ({ page }) => {
  await inMacApp(page, { wake: true });
  await page.goto('/');
  const call = (detail: string): Promise<boolean> => page.evaluate((detail) => dispatchEvent(new CustomEvent('atlas:talk', { detail })), detail);
  for (const visit of [1, 2]) {
    await expect(page.getByRole('main')).toBeVisible();
    await page.evaluate(() => void (window.orders = []));
    await call(visit === 1 ? "what's next?" : '');
    await expect(listening(page)).toBeVisible();
    if (visit === 1) await expect.poll(() => spoken(page)).toContain('planned');
    const given = (await orders(page)).filter((order) => order === 'begin' || order === 'say');
    expect(given).toEqual(visit === 1 ? ['begin', 'say'] : ['begin']);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  }
});

test('a goodbye puts Atlas on mute until somebody calls it, and the tokens can be seen', async ({ page }) => {
  await inMacApp(page, { wake: true });
  await page.route('**/api/talk/usage', (route) => route.fulfill({ json: { '2020-01-01': { talk: { times: 1, fresh: 1000, again: 200, wrote: 34 }, jobs: { times: 0, fresh: 0, again: 0, wrote: 0 }, free: 3 } } }));
  await page.goto('/company');
  await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
  await page.evaluate(() => dispatchEvent(new CustomEvent('atlas:talk', { detail: "what's next?" })));
  await expect(listening(page)).toBeVisible();
  await tell(page, { kind: 'turn', text: "Hold on, I'm talking to someone." });
  await expect(panel(page)).toBeHidden();
  await expect(page.getByText('Atlas is on mute. Say "Hey Atlas" when you need it.')).toBeVisible();
  const given = await orders(page);
  expect(given.lastIndexOf('end')).toBeGreaterThan(given.lastIndexOf('begin'));
  await page.evaluate(() => dispatchEvent(new CustomEvent('atlas:talk', { detail: '' })));
  await expect(listening(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/settings/talk');
  await expect(page.getByRole('row', { name: /Since Atlas counts/ })).toContainText('1,2343 of 4');
});

test('another Chrome profile gets a name in the settings and opens by it', async ({ page }) => {
  await inMacApp(page);
  await page.goto('/settings/talk');
  const path = page.getByLabel('Profile path');
  await page.getByLabel('I call this profile').fill('School');
  await path.fill('/somewhere/else');
  await page.getByRole('button', { name: 'Add the profile' }).click();
  await expect(page.getByText('It should end in "Default"')).toBeVisible();
  await path.fill('/Users/ana/Library/Application Support/Google/Chrome/Profile 2');
  await page.getByRole('button', { name: 'Add the profile' }).click();
  await expect(page.getByRole('button', { name: 'Remove school' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+.');
  await type(page, 'Open my school Chrome');
  await expect(panel(page)).toContainText('Your school Chrome is open.');
  expect(await moves(page)).toContainEqual({ do: 'chrome', folder: 'Profile 2' });
});

test('the settings say why Atlas hears nobody, and it can learn how somebody says its name', async ({ page }) => {
  await inMacApp(page, { wake: true, why: 'call' });
  await page.goto('/settings/talk');
  await expect(page.getByText('another app is using the microphone')).toBeVisible();
  await page.evaluate(() => Object.assign(window.app, { why: 'hears' }));
  await expect(page.getByText('Atlas is listening for its name.')).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: 'Test whether it hears me' }).click();
  await expect.poll(() => orders(page)).toContain('tryWake');
  await tell(page, { kind: 'tried', text: 'Hey Atlas', isCall: true });
  await tell(page, { kind: 'tried', text: 'He and this', isCall: false });
  const heard = page.getByRole('list', { name: 'What it heard' });
  await expect(heard).toContainText('It would have answered.');
  await heard.getByRole('button', { name: 'I said Hey Atlas' }).click();
  await expect(heard).toContainText('It knows this now.');
  await page.getByRole('button', { name: 'Forget how I say it' }).click();
  await expect(page.getByRole('button', { name: 'Forget how I say it' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => page.evaluate(() => window.orders.filter((order) => order.do === 'tryWake').length)).toBe(2);
});

test('with a voice, the day follows the sentence that is heard', async ({ page }) => {
  await inMacApp(page);
  await page.goto('/start');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  await tell(page, { kind: 'turn', text: 'Start my day' });
  const said = async (): Promise<string[]> => page.evaluate(() => window.orders.filter((order) => order.do === 'say').map(({ text }) => text ?? ''));
  await expect.poll(said).toContainEqual(expect.stringMatching(/calendar|event/));
  const sentence = (await said()).find((text) => /calendar|event/.test(text))!;
  await tell(page, { kind: 'state', state: 'speaking' });
  await tell(page, { kind: 'saying', text: sentence });
  await expect(page.locator('section[data-is-lit]')).toHaveAccessibleName('Coming up');
  // It stays there for as long as the voice needs.
  await page.waitForTimeout(400);
  await expect(page.locator('section[data-is-lit]')).toHaveAccessibleName('Coming up');
  await tell(page, { kind: 'state', state: 'listening' });
  await expect(page.locator('section[data-is-lit]')).toHaveCount(0);
});

test('timers, alarms, reminders and the volume work at once, without Claude', async ({ page }) => {
  await inMacApp(page);
  await page.addInitScript(() => {
    let level = 40;
    let alarms: { id: number; at: number; text: string }[] = [];
    const atlasDesk = {
      postMessage: async (order: { do: string; text?: string; at?: number; id?: number | null; to?: number }) => {
        if (order.do === 'alarm') alarms.push({ id: alarms.length + 1, at: order.at!, text: order.text! });
        if (order.do === 'noAlarm') alarms = alarms.filter(({ id }) => order.id !== null && id !== order.id);
        if (order.do === 'setVolume') level = order.to!;
        return { alarms, id: alarms.length, level, done: true };
      },
    };
    Object.assign((window as unknown as { webkit: { messageHandlers: object } }).webkit.messageHandlers, { atlasDesk });
  });
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  const answers: [string, string | RegExp][] = [
    ['Set a timer for ten minutes', 'Your timer is set for 10 minutes.'],
    ['Remind me in 20 minutes to check the oven', 'Okay, in 20 minutes: check the oven.'],
    ['How long is left on the timer?', /2 are running: .+ left and .+ left for "check the oven"/],
    ['Cancel my timers', 'All 2 are off.'],
    ['Turn the volume up', 'The volume is at 52 percent.'],
    ['Set an alarm for 7 am', /Your alarm is set for 7 am/],
    ['Remind me tomorrow at 9 am to call Ana', "I'll tell you when it's time."],
    ['How long is left on the timer?', /for your alarm and at 9 am tomorrow for "Call Ana"|at 9 am tomorrow for "Call Ana"/],
    // Taking back the event takes back the ringing too.
    ['Undo that', 'Taken back.'],
  ];
  for (const [words, answer] of answers) {
    await type(page, words);
    await expect(panel(page).getByRole('log'), words).toContainText(answer);
  }
  await type(page, 'Are there any alarms?');
  await expect(panel(page).getByRole('log')).toContainText(/One is running: .*for your alarm\./);
});

test('a timer that ends during a conversation is said in it', async ({ page }) => {
  await inMacApp(page);
  await page.goto('/company');
  await page.keyboard.press('ControlOrMeta+.');
  await page.getByRole('button', { name: 'Talk out loud' }).click();
  await expect(listening(page)).toBeVisible();
  await tell(page, { kind: 'timer', text: "Time's up: check the oven." });
  await expect(panel(page).getByRole('log')).toContainText("Time's up: check the oven.");
  expect(await spoken(page)).toContain("Time's up: check the oven.");
});
