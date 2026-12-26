import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oddPlace, readFolder, relationOf } from '../../server/workspaces/folders.ts';

let root: string;
const at = (...parts: string[]): string => nodePath.join(root, ...parts);
beforeAll(async () => {
  root = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-folders-'));
  await fs.mkdir(at('Work/Sales'), { recursive: true });
  await fs.mkdir(at('Work two'));
  await fs.symlink(at('Work'), at('Link'), 'junction');
});
afterAll(() => fs.rm(root, { recursive: true }));

describe('how two folders lie to each other', () => {
  it('knows the same folder, one inside and one around', async () => {
    expect(await relationOf(at('Work'), at('Work'))).toBe('same');
    expect(await relationOf(at('Work', 'Sales'), at('Work'))).toBe('inside');
    expect(await relationOf(root, at('Work'))).toBe('around');
    expect(await relationOf(at('Work two'), at('Work'))).toBeNull();
  });

  it('looks through links', async () => {
    expect(await relationOf(at('Link'), at('Work'))).toBe('same');
    expect(await relationOf(at('Link', 'Sales'), at('Work'))).toBe('inside');
    expect(await relationOf(at('Work'), at('Link', 'Sales'))).toBe('around');
  });

  it('is not fooled by letter case where the disk does not care about it', async () => {
    const same = await fs.stat(at('WORK')).then(() => true, () => false);
    expect(await relationOf(at('WORK'), at('Work'))).toBe(same ? 'same' : null);
    expect(await relationOf(at('WORK', 'sales', 'New'), at('Work'))).toBe(same ? 'inside' : null);
  });

  it('also judges folders that are not there yet', async () => {
    expect(await relationOf(at('Work', 'New', 'Deep'), at('Work'))).toBe('inside');
    expect(await relationOf(at('Link', 'New'), at('Work'))).toBe('inside');
    expect(await relationOf(at('Gone'), at('Gone'))).toBe('same');
    expect(await relationOf(at('Gone', 'In'), at('Gone'))).toBe('inside');
    expect(await relationOf(root, at('Gone', 'In'))).toBe('around');
    expect(await relationOf(at('Gone too'), at('Gone'))).toBeNull();
  });
});

describe('folders that make no good workspace', () => {
  it('needs a whole path', () => {
    expect(readFolder(' ~/Atlas Personal ')).toBe(nodePath.join(os.homedir(), 'Atlas Personal'));
    expect(readFolder(at('Work', '..', 'New'))).toBe(at('New'));
    for (const folder of ['', '   ', null, 7, 'Atlas', './Atlas', '../Atlas', '~someone/Atlas', `${root}\0/x`, `/${'a'.repeat(1001)}`]) expect(() => readFolder(folder), String(folder)).toThrow();
  });

  it('refuses the home folder, a disk, hidden folders and the settings of Atlas', async () => {
    expect(await oddPlace(os.homedir())).toContain('everything');
    expect(await oddPlace(nodePath.dirname(os.homedir()))).toContain('everything');
    expect(await oddPlace(nodePath.parse(root).root)).not.toBeNull();
    expect(await oddPlace(nodePath.join(os.homedir(), '.ssh'))).toContain('hidden');
    expect(await oddPlace(at('.claude', 'skills'))).toContain('hidden');
    expect(await oddPlace(at('Work'))).toBeNull();
    const before = process.env.ATLAS_CONFIG;
    process.env.ATLAS_CONFIG = at('Settings');
    expect(await oddPlace(at('Settings', 'plugins'))).toContain('its own list');
    expect(await oddPlace(root)).toContain('its own list');
    if (before === undefined) delete process.env.ATLAS_CONFIG;
    else process.env.ATLAS_CONFIG = before;
  });

  it('looks where a link leads', async () => {
    await fs.symlink(os.homedir(), at('Innocent'), 'junction');
    expect(await oddPlace(at('Innocent'))).toContain('everything');
  });
});
