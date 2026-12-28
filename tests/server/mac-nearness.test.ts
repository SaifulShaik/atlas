import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';

/** When the Mac app says hello to somebody who comes home. No Bluetooth is used here. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('coming home', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-near-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    execFileSync(SWIFT, ['-swift-version', '5', nodePath.join(mac, 'Nearness.swift'), nodePath.join(mac, 'check/nearness/main.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const looks = (...lines: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), ['room'], { input: `${lines.join('\n')}\n`, encoding: 'utf8' }).trimEnd().split('\n');

  it('greets after a while away, and not when Atlas has just been opened', () => {
    expect(looks('30 -60')).toEqual(['near']);
    expect(looks('30 -60', '10 - x180', '10 -60', '30 -60 x20')).toEqual(['back after 30', 'near']);
  });

  it('is not fooled by a phone that says nothing for a while, or that is at the edge', () => {
    expect(looks('30 -60', '10 - x60', '10 -60')).toEqual(['near']);
    expect(looks('30 -70', '30 -82 x200')).toEqual(['near']);
    expect(looks('30 -60', '10 - x20')).toEqual(['gone']);
  });

  it('does not count as home what is outside the radius', () => {
    expect(looks('30 -60', '10 - x180', '10 -88 x5')).toEqual(['gone']);
    expect(looks('30 -60', '10 -88 x180', '10 -70')).toEqual(['back after 30', 'near']);
  });

  it('believes somebody who said that they go out, but waits until they are gone', () => {
    expect(looks('30 -60', 'outing', '30 -60 x10', '10 - x30', '10 -60', '10 - x30', '10 -60')).toEqual(['back after 5', 'near']);
    expect(looks('30 -60', 'outing', '10 - x6', '10 -60')).toEqual(['near']);
  });

  it('says nothing after a night next to the phone, and asks about an outing the Mac slept through', () => {
    expect(looks('30 -60', '28800 -60')).toEqual(['near']);
    expect(looks('30 -60', 'outing', '2400 -60')).toEqual(['back after 40', 'near']);
  });

  it('finds the right words', () => {
    expect(looks('say Ana|How was your run?|40|9', 'say Ana||300|18', 'say Ana||30|18', 'say ||300|9').slice(0, 4)).toEqual(['Hey Ana, how was your run?', 'Hey Ana, how was your day today?', 'Hey Ana, welcome back.', 'Hey, welcome back.']);
  });
});
