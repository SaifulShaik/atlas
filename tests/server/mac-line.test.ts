import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openLink, type AppLink } from '../../server/phone/link.ts';
import { PROJECT } from '../../server/project.ts';
import type { PhoneStatus } from '../../shared/types.ts';
import { eventually } from '../helpers/server.ts';
import { testDesk } from '../helpers/workspaces.ts';

const SWIFT = '/usr/bin/swiftc';
const secret = 'ab'.repeat(32);
const workspace = '0123456789abcdef';
const key = `${workspace}.${'a'.repeat(24)}`;

/** The Swift side of the line, built from the files of the Mac app, with a store that only remembers. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('the line in the Mac app', () => {
  let dir: string;
  let app: ChildProcess;
  let link: AppLink;
  let heard = '';

  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-line-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', nodePath.join(mac, 'Line.swift'), nodePath.join(mac, 'check/main.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  const begin = (access: string): void => {
    heard = '';
    app = spawn(nodePath.join(dir, 'check'), [secret, access], { stdio: 'pipe' });
    app.stderr!.on('data', (text) => (heard += text));
    link = openLink({ secret, input: app.stdout!, output: app.stdin! });
  };
  afterEach(() => void app.kill());
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const wish = (change: object = {}) => ({ key, title: 'Server: payment, £20, 20 Mar', note: 'From "Ours"', at: '2026-03-17T09:00', ...change });
  const write = (put: unknown[], detail: object = {}) => link.ask('reminders.write', { list: 'business', workspace, put, remove: [], ...detail });

  it('asks the person only when told to', async () => {
    begin('unasked');
    expect(await link.ask('reminders.access', { prompt: false })).toEqual({ access: 'unasked' });
    await expect(link.ask('reminders.read', { list: 'business', workspace })).rejects.toThrow('does not let');
    expect(await link.ask('reminders.access', { prompt: true })).toEqual({ access: 'yes' });
  });

  it('writes, reads back by its marks, and takes away', async () => {
    begin('yes');
    await write([wish(), wish({ key: `${workspace}.${'b'.repeat(24)}`, title: 'Zürich 🕰️ (done)' })]);
    expect(heard).toContain('Server: payment, £20, 20 Mar @ 17/3 9:0');
    const { items, account } = await link.ask<{ items: { key: string; done: boolean }[]; account: string }>('reminders.read', { list: 'business', workspace });
    expect(account).toBe('iCloud');
    expect(items.sort((a, b) => a.key.localeCompare(b.key))).toEqual([{ key, done: false }, { key: `${workspace}.${'b'.repeat(24)}`, done: true }]);
    await write([], { remove: [key] });
    expect((await link.ask<{ items: unknown[] }>('reminders.read', { list: 'business', workspace })).items).toHaveLength(1);
    expect((await link.ask<{ items: unknown[] }>('reminders.read', { list: 'personal', workspace })).items).toEqual([]);
  });

  it('takes names as plain words', async () => {
    begin('yes');
    await write([wish({ title: 'Pay\natlas:x\u0007 now', note: `x\natlas:${workspace}.${'c'.repeat(24)}` })]);
    expect(heard).toContain('Pay atlas:x  now @');
    expect((await link.ask<{ items: { key: string }[] }>('reminders.read', { list: 'business', workspace })).items.map((one) => one.key)).toEqual([key]);
  });

  it('refuses other lists, foreign keys and days that do not exist', async () => {
    begin('yes');
    await expect(write([wish()], { list: 'Shopping' })).rejects.toThrow('not a list of Atlas');
    await expect(write([wish()], { workspace: '../x' })).rejects.toThrow('not a list of Atlas');
    await expect(write([wish({ key: `fedcba9876543210.${'a'.repeat(24)}` })])).rejects.toThrow('not reminders of this workspace');
    await expect(write([], { remove: ['milk'] })).rejects.toThrow('not reminders of this workspace');
    for (const at of ['2026-02-30T09:00', '2026-03-17', '2026-03-17T25:00', '']) await expect(write([wish({ at })])).rejects.toThrow('no day');
    await expect(write([wish({ title: ' ' })])).rejects.toThrow('no name');
    await expect(write([wish({ title: 'Fail' })])).rejects.toThrow('No room.');
    await expect(link.ask('files.read')).rejects.toThrow('does not know');
    expect(heard).toBe('');
  });

  it('ignores lines without the secret', async () => {
    begin('yes');
    app.stdin!.write(`{"id":1,"ask":"reminders.access"}\n${'cd'.repeat(32)} {"id":1,"ask":"reminders.access"}\n`);
    await eventually(() => expect(heard).toBe('not for me\nnot for me\n'));
  });

  it('tells news', async () => {
    begin('yes');
    const news = new Promise((resolve) => link.onNews(resolve));
    await link.ask('network.follow', { on: true });
    expect(await news).toBe('network');
  });

  it('works together with the server', async () => {
    begin('unasked');
    process.env.ATLAS_CONFIG = nodePath.join(dir, 'config');
    const desk = await testDesk({ 'Business/Sales/Calls.md': '- [ ] Ring Ana due:2026-03-09\n' }, { phone: { link, now: () => new Date('2026-03-04T12:00:00') } });
    const { body } = await desk.api<PhoneStatus>('PUT', '/api/phone/reminders', { on: true, tasks: true });
    expect(body.reminders).toMatchObject({ on: true, problem: null, account: 'iCloud' });
    expect(heard).toContain('business: Ring Ana @ 9/3 9:0');
    await desk.close();
  });
});
