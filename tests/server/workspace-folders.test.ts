import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { relationOf } from '../../server/workspaces/folders.ts';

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
