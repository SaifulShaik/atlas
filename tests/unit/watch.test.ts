import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Vault } from '../../server/vault.ts';
import { watchVault } from '../../server/watch.ts';

vi.mock('node:fs', async (original) => ({ ...(await original<typeof fs>()), watch: vi.fn() }));

const vault = { root: '/vault' } as Vault;
let report: (event: string, name: string | null) => void;
let watcher: EventEmitter;
beforeEach(() => {
  vi.useFakeTimers();
  watcher = Object.assign(new EventEmitter(), { close: vi.fn() });
  vi.mocked(fs.watch).mockImplementation(((_path: string, _options: unknown, listener: typeof report) => {
    report = listener;
    return watcher;
  }) as unknown as typeof fs.watch);
});
afterEach(() => vi.useRealTimers());

it('looks once after a burst of changes and ignores hidden files', async () => {
  const rescan = vi.fn(async () => {});
  const stop = watchVault(vault, rescan);
  await vi.advanceTimersByTimeAsync(3000);
  rescan.mockClear();
  report('change', '.atlas/settings.json');
  await vi.advanceTimersByTimeAsync(200);
  expect(rescan).not.toHaveBeenCalled();
  for (const name of ['A.md', 'B.md', 'Sales/C.md']) report('rename', name);
  await vi.advanceTimersByTimeAsync(200);
  expect(rescan).toHaveBeenCalledTimes(1);
  stop();
});

it('still looks when the system never reports a change', async () => {
  const rescan = vi.fn(async () => {});
  const stop = watchVault(vault, rescan);
  await vi.advanceTimersByTimeAsync(2500);
  expect(rescan).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(rescan).toHaveBeenCalledTimes(3);
  stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(rescan).toHaveBeenCalledTimes(3);
});

it('looks more often when watching fails', async () => {
  const rescan = vi.fn(async () => {});
  const stop = watchVault(vault, rescan);
  watcher.emit('error', new Error('not supported'));
  await vi.advanceTimersByTimeAsync(2500);
  rescan.mockClear();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(rescan.mock.calls.length).toBeGreaterThanOrEqual(2);
  stop();
});
