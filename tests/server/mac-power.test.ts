import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';

/** When the Mac app may keep a microphone open for "Hey Atlas". None is opened here. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('waiting for "Hey Atlas"', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-power-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', nodePath.join(mac, 'Power.swift'), nodePath.join(mac, 'check/power/main.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const ask = (...cases: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), { input: `${cases.join('\n')}\n`, encoding: 'utf8' }).trimEnd().split('\n');

  it('is off until somebody chooses it, and then only while the Mac is plugged in', () => {
    expect(ask('ready plugged', 'ready plugged chosen', 'ready chosen', 'ready chosen always', 'ready always').slice(0, 5)).toEqual(['rests', 'waits', 'rests', 'waits', 'rests']);
  });

  it('keeps every other pause, plugged in or not', () => {
    const pauses = ['talking', 'away', 'low'].flatMap((pause) => [`ready chosen plugged ${pause}`, `ready chosen always ${pause}`]);
    expect(ask('chosen plugged always', ...pauses).slice(0, 7)).toEqual(Array(7).fill('rests'));
  });

  it('says why nobody is heard', () => {
    const why = (words: string): string => ask(`why ready ${words}`)[0]!.split(' ')[1]!;
    expect(['', 'chosen', 'chosen plugged', 'chosen always low', 'chosen always call', 'chosen always closed', 'chosen always talking'].map(why)).toEqual(['off', 'battery', 'hears', 'lowPower', 'call', 'closed', 'hears']);
  });

  it('knows where the power comes from', () => {
    expect(ask('').at(-1)).toMatch(/^plugged: (true|false)$/);
  });
});
