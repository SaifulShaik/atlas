import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Devices } from '../../server/phone/devices.ts';

const DAY = 24 * 60 * 60_000;
let dir: string;
let file: string;
let now = 0;
const open = (): Promise<Devices> => Devices.open(file, () => now);
beforeEach(async () => {
  now = 1_800_000_000_000;
  dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-devices-'));
  file = nodePath.join(dir, 'phone', 'access.json');
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

describe('phones that may come in', () => {
  it('are known by their token, which is nowhere on this computer', async () => {
    const { token, device } = await (await open()).add('  Ana\u202E\n phone ', 'a');
    const again = await open();
    expect(again.find(token)).toEqual({ ...device, name: 'Ana phone' });
    for (const wrong of [undefined, '', 'x', token.slice(1), device.hash, device.id]) expect(again.find(wrong)).toBeNull();
    expect(await fs.readFile(file, 'utf8')).not.toContain(token);
    if (process.platform !== 'win32') expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
  });

  it('end after 60 days without use, and each use counts anew', async () => {
    const devices = await open();
    const { token, device } = await devices.add('A', 'a');
    now += 59 * DAY;
    devices.seen(devices.find(token)!);
    now += 59 * DAY;
    expect(devices.find(token)?.id).toBe(device.id);
    now += DAY;
    expect(devices.find(token)).toBeNull();
    expect(devices.all).toEqual([]);
    // What was seen is written in the background. The folder goes after that.
    await devices.setAddress(null);
  });

  it('are gone at once when removed', async () => {
    const devices = await open();
    const { token, device } = await devices.add('A', 'a');
    const other = await devices.add('B', 'b');
    const done = devices.remove(({ id }) => id === device.id);
    expect(devices.find(token)).toBeNull();
    expect(await done).toMatchObject([{ id: device.id }]);
    expect((await open()).find(token)).toBeNull();
    expect((await open()).find(other.token)).not.toBeNull();
  });

  it('are none when the file is damaged', async () => {
    await fs.mkdir(nodePath.dirname(file));
    for (const text of ['{', '[]', '{"address":5,"devices":"all"}', '{"devices":[null,{"id":"x","workspace":"a","hash":"","added":1,"seen":9e15}]}']) {
      await fs.writeFile(file, text);
      const devices = await open();
      expect([devices.address, devices.all]).toEqual([null, []]);
    }
  });

  it('cannot fill the disk', async () => {
    const devices = await open();
    for (let i = 0; i < 20; i++) await devices.add('A', 'a');
    await expect(devices.add('A', 'a')).rejects.toThrow('Remove one first');
  });
});
