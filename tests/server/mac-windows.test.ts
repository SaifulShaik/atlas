import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';
const MAC = { x: 0, y: 0, w: 1400, h: 900, own: true };
const MONITOR = { x: 1400, y: 0, w: 2000, h: 1100, own: false };

/** Where the Mac app puts windows, and what it refuses to open. No window and no app opens here. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('windows of the Mac app', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-places-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', nodePath.join(mac, 'Places.swift'), nodePath.join(mac, 'check/places/main.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
    for (const name of ['Notes.app', 'Safari.app', 'secret.sh', '.Hidden.app']) await fs.mkdir(nodePath.join(dir, 'apps', name), { recursive: true });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const ask = (...lines: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), [nodePath.join(dir, 'apps')], { input: `${lines.join('\n')}\n`, encoding: 'utf8' }).trimEnd().split('\n').map((line) => line.trim());
  const open = (windows: object[], screens: object[], home = 0): string =>
    ask(`${JSON.stringify({ do: 'open', workspace: 'w', windows })}\t${JSON.stringify({ screens, home })}`)[0]!;
  const calendar = { path: '/calendar', screen: 'monitor' };
  const note = { path: '/note/Pricing', screen: 'monitor' };

  it('finds the screen somebody means', () => {
    expect(open([calendar], [MAC, MONITOR])).toBe('/calendar 1400,0 2000x1100');
    // Atlas itself is on the monitor.
    expect(open([calendar], [MAC, MONITOR], 1)).toBe('/calendar 2300,320 1100x780');
    expect(open([{ ...calendar, screen: 'mac' }], [MAC, MONITOR], 1)).toBe('/calendar 0,0 1400x900');
    expect(open([{ ...calendar, screen: 'other' }], [MONITOR, MAC], 1)).toBe('/calendar 1400,0 2000x1100');
    expect(open([{ ...calendar, screen: 'both' }], [MAC, MONITOR])).toBe('/calendar 300,120 1100x780 | /calendar 1400,0 2000x1100');
  });

  it('puts several next to each other', () => {
    expect(open([calendar, note], [MAC, MONITOR])).toBe('/calendar 1400,0 1000x1100 | /note/Pricing 2400,0 1000x1100');
    expect(open([{ ...calendar, screen: 'here', side: 'split', isMain: true }, { ...note, screen: 'here', side: 'split' }], [MAC])).toBe('/calendar* 0,0 700x900 | /note/Pricing 700,0 700x900');
    expect(open([{ ...calendar, side: 'right' }, { ...note, side: 'left' }], [MAC, MONITOR])).toBe('/calendar 2400,0 1000x1100 | /note/Pricing 1400,0 1000x1100');
  });

  it('works with one screen, and says that the other one is missing', () => {
    expect(open([calendar], [MAC])).toBe('missing /calendar 300,120 1100x780');
    expect(open([{ ...calendar, screen: 'both' }], [MAC])).toMatch(/^missing/);
  });

  it('puts a view where it was the last time', () => {
    expect(open([{ path: '/remembered', screen: 'here' }], [MAC, MONITOR])).toBe('/remembered 100,100 500x400');
    expect(open([{ path: '/remembered', screen: 'monitor' }], [MAC, MONITOR])).toBe('/remembered 1400,0 2000x1100');
  });

  it('opens views of Atlas and nothing else', () => {
    const bad = ['https://example.com', '//example.com/x', '/%2Fexample.com', 'file:///etc/passwd', '/api/notes', '/%61pi/notes', '/a/../api/x', '/a b', '/\\example.com', '', 'calendar', `/${'a'.repeat(1000)}`];
    const orders = [
      ...bad.map((path) => ({ do: 'open', workspace: 'w', windows: [{ path, screen: 'here' }] })),
      { do: 'open', workspace: 'w', windows: [] },
      { do: 'open', workspace: 'w', windows: Array.from({ length: 7 }, () => calendar) },
      { do: 'open', workspace: '../x', windows: [calendar] },
      { do: 'open', workspace: 'w', windows: [{ path: '/calendar', screen: 'moon' }] },
      { do: 'shell', name: 'ls' },
      { do: 'launch' },
      ...['', 'Profile', 'Profile 2 --load-extension=/x', '../Profile 2', 'Profile 2\n', 'Guest'].map((folder) => ({ do: 'chrome', folder })),
    ];
    expect(ask(...orders.map((order) => JSON.stringify(order)))).toEqual(orders.map(() => 'refused'));
    expect(ask(JSON.stringify({ do: 'open', workspace: 'w', windows: [{ path: '/note/Daily%2F2026.md?x=1', screen: 'here' }] }))).toEqual(['fine']);
  });

  it('opens a profile of Chrome only by its folder', () => expect(ask(JSON.stringify({ do: 'chrome', folder: 'Default' }), JSON.stringify({ do: 'chrome', folder: 'Profile 12' }))).toEqual(['fine', 'fine']));

  it('opens an app only by its whole name', () => {
    const launch = (name: string): string => ask(JSON.stringify({ do: 'launch', name }))[0]!;
    expect(launch('notes')).toBe('opens Notes');
    for (const name of ['Note', 'secret', 'secret.sh', '.Hidden', '../apps/Notes', '/Applications/Safari.app', 'Safari.app', 'Notes; ls']) expect(launch(name), name).toBe('no app');
  });
});
