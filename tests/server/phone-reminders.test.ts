import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { start } from '../../server/main.ts';
import type { PhoneStatus } from '../../shared/types.ts';
import { fakeMac } from '../helpers/phone.ts';
import { eventually } from '../helpers/server.ts';
import { testDesk, type TestDesk } from '../helpers/workspaces.ts';

const sub = (next: string, more = ''): string => `---\ntype: subscription\nprice: 20\ncurrency: GBP\nevery: year\nnext: ${next}\n${more}---\n`;
const now = (): Date => new Date('2026-03-04T12:00:00');

let desk: TestDesk;
let { mac, link } = fakeMac();
const titles = (list = 'business'): string[] => mac.lists[list]!.map(({ title }) => title).sort();
const change = (body: object) => desk.api<PhoneStatus & { error: { code: string; message: string } }>('PUT', '/api/phone/reminders', body);

const begin = async (options: Parameters<typeof fakeMac>[0] = {}, withApp = true): Promise<void> => {
  ({ mac, link } = fakeMac(options));
  desk = await testDesk(
    { 'Business/Operations/Server.md': sub('2026-03-20'), 'Business/Sales/Calls.md': '- [ ] Ring Ana due:2026-03-09\n', 'Private/Money/Gym.md': sub('2026-03-25') },
    { phone: { link: withApp ? link : null, now, quiet: 10 } },
  );
};
beforeEach(async () => {
  // Each test has a folder of its own for the switches.
  process.env.ATLAS_CONFIG = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-phone-'));
});
afterEach(async () => {
  await desk.close();
  await fs.rm(process.env.ATLAS_CONFIG!, { recursive: true, force: true });
});

describe('reminders on the phone', () => {
  it('are off at first, and the Mac is not even asked', async () => {
    await begin();
    const { body } = await desk.api<PhoneStatus>('GET', '/api/phone');
    expect(body.reminders).toMatchObject({ able: true, on: false, tasks: false, time: '09:00', count: 1, list: 'Atlas' });
    await desk.api('POST', '/api/notes', { path: 'A.md', content: sub('2026-03-21') });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(mac.asked).toEqual([]);
  });

  it('go into the list when somebody switches them on, and follow the notes', async () => {
    await begin({ access: 'unasked' });
    const { body } = await change({ on: true });
    expect(body.reminders).toMatchObject({ on: true, account: 'iCloud', problem: null, checkedAt: now().getTime() });
    expect(mac.lists.business).toMatchObject([{ title: 'Server: payment, £20, 20 Mar', at: '2026-03-17T09:00' }]);
    await change({ tasks: true, time: '07:30' });
    expect(titles()).toEqual(['Ring Ana', 'Server: payment, £20, 20 Mar']);
    expect(mac.lists.business!.map(({ at }) => at).sort()).toEqual(['2026-03-09T07:30', '2026-03-17T07:30']);
    await desk.api('DELETE', '/api/notes/Operations/Server.md');
    await eventually(() => expect(titles()).toEqual(['Ring Ana']));
    expect(await fs.readFile(nodePath.join(desk.at('Business'), '.atlas/settings.json'), 'utf8')).not.toContain('07:30');
  });

  it('bring events and the routine only with switches of their own', async () => {
    await begin();
    await desk.api('POST', '/api/notes', { path: 'Daily/Call.md', content: '---\ntype: event\ndate: 2026-03-05\nstart: 10:00\n---\n' });
    await desk.api('POST', '/api/notes', { path: 'Daily/Mine.md', content: '---\ntype: routine\nstarts: 2026-03-09\n---\n- 06:10 Run\n' });
    expect((await change({ on: true })).body.reminders).toMatchObject({ routine: false, events: false, count: 1 });
    await change({ events: true });
    expect(mac.lists.business!.find(({ title }) => title === 'Call')?.at).toBe('2026-03-05T10:00');
    expect((await change({ routine: true })).body.reminders).toMatchObject({ routine: true, events: true, count: 4 });
    expect(mac.lists.business!.filter(({ title }) => title === 'Run').map(({ at }) => at).sort()).toEqual(['2026-03-09T06:10', '2026-03-10T06:10']);
    expect((await change({ routine: 'yes' })).status).toBe(400);
    await change({ events: false, routine: false });
    expect(titles()).toEqual(['Server: payment, £20, 20 Mar']);
  });

  it('stay off when macOS or the person says no', async () => {
    await begin({ access: 'unasked' });
    mac.says = 'no';
    expect((await change({ on: true })).body.error).toMatchObject({ code: 'not_allowed', message: expect.stringContaining('System Settings') });
    expect((await desk.api<PhoneStatus>('GET', '/api/phone')).body.reminders.on).toBe(false);
  });

  it('never ask macOS for permission by themselves', async () => {
    await begin();
    await change({ on: true });
    mac.access = 'unasked';
    mac.asked = [];
    await desk.api('POST', '/api/notes', { path: 'A.md', content: sub('2026-03-21') });
    await eventually(async () => expect((await desk.api<PhoneStatus>('GET', '/api/phone')).body.reminders.problem).toContain('System Settings'));
    expect(mac.asked.map(({ ask }) => ask)).toEqual(['reminders.access']);
    expect(mac.access).toBe('unasked');
  });

  it('do not come back once they were ticked or deleted', async () => {
    await begin();
    await change({ on: true, tasks: true });
    mac.lists.business!.find(({ title }) => title === 'Ring Ana')!.done = true;
    mac.lists.business = mac.lists.business!.filter(({ title }) => title === 'Ring Ana');
    await desk.api('POST', '/api/notes', { path: 'A.md', content: sub('2026-03-21') });
    await eventually(() => expect(titles()).toEqual(['A: payment, £20, 21 Mar', 'Ring Ana']));
    expect(mac.lists.business!.filter(({ done }) => done)).toHaveLength(1);
  });

  it('leave the Mac alone when a change of the notes changes nothing for them', async () => {
    await begin();
    await change({ on: true });
    mac.asked = [];
    await desk.api('POST', '/api/notes', { path: 'Sales/Idea.md', content: 'Nothing with a date.' });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(mac.asked).toEqual([]);
  });

  it('go away when switched off, but not what was ticked, and other reminders are not touched', async () => {
    await begin();
    await change({ on: true, tasks: true });
    mac.lists.business!.find(({ title }) => title === 'Ring Ana')!.done = true;
    mac.lists.business!.push({ key: 'milk', title: 'Buy milk', note: '', at: '', done: false });
    expect((await change({ on: false })).body.reminders.on).toBe(false);
    expect(titles()).toEqual(['Buy milk', 'Ring Ana']);
  });

  it('can be switched off after macOS took the permission back', async () => {
    await begin();
    await change({ on: true });
    mac.access = 'no';
    expect((await change({ on: false })).body.reminders).toMatchObject({ on: false, problem: expect.stringContaining('Delete the list "Atlas"') });
  });

  it('keep business and private life apart, each with its own switch and list', async () => {
    await begin();
    await change({ on: true });
    const { body } = await desk.api('POST', '/api/workspaces', { name: 'Private', kind: 'personal', folder: desk.at('Private') });
    await desk.open('Private');
    expect((await desk.api<PhoneStatus>('GET', '/api/phone')).body.reminders).toMatchObject({ on: false, list: 'Atlas Personal' });
    await change({ on: true });
    expect(titles()).toEqual(['Server: payment, £20, 20 Mar']);
    expect(titles('personal')).toEqual(['Gym: payment, £20, 25 Mar']);
    // Off the list of workspaces means off the phone.
    await desk.open('Business');
    await desk.api('DELETE', `/api/workspaces/${body.id}`);
    await eventually(() => expect(titles('personal')).toEqual([]));
    expect(titles()).toHaveLength(1);
  });

  it('are remembered on this computer and looked at again after a start', async () => {
    await begin();
    await change({ on: true });
    mac.lists.business = [];
    await fs.writeFile(desk.at('Business/Operations/New.md'), sub('2026-03-22'));
    await desk.restart();
    await eventually(() => expect(titles()).toEqual(['New: payment, £20, 22 Mar']));
    if (process.platform !== 'win32') expect((await fs.stat(nodePath.join(process.env.ATLAS_CONFIG!, 'phone-reminders.json'))).mode & 0o777).toBe(0o600);
  });

  it('need the Mac app, and words that make sense', async () => {
    await begin({}, false);
    expect((await change({ on: true })).body.error.code).toBe('no_app');
    for (const body of [{ on: 'yes' }, { time: '9' }, { time: '24:00' }, { tasks: 1 }]) expect((await change(body)).status).toBe(400);
  });

  it('stay away from the phone in the sample company', async () => {
    await begin();
    const demo = await start({ vaultDir: desk.at('Business'), demo: true, phone: { link, now }, log: () => {} });
    const headers = { 'x-atlas': '1', 'x-atlas-workspace': 'demo', 'content-type': 'application/json' };
    expect((await fetch(`${demo.url}/api/phone/reminders`, { method: 'PUT', headers, body: '{"on":true}' })).status).toBe(409);
    expect((await fetch(`${demo.url}/api/phone/calendar`)).status).toBe(409);
    expect(mac.asked).toEqual([]);
    await demo.close();
  });

  it('come as a calendar file too', async () => {
    await begin({}, false);
    const response = await fetch(`${desk.app.url}/api/phone/calendar`);
    expect(response.headers.get('content-disposition')).toContain('.ics');
    expect(await response.text()).toContain('SUMMARY:Server: payment\\, £20\\, 20 Mar');
  });
});
