import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';

/** Timers and alarms of the Mac app, with a clock that only pretends. Nothing rings here. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('the desk', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-desk-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    const files = ['Desk', 'Line', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Bridge', 'Power', 'check/desk/main'].map((name) => nodePath.join(mac, `${name}.swift`));
    execFileSync(SWIFT, ['-swift-version', '5', ...files, '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const run = (...lines: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), { input: `${lines.join('\n')}\n`, encoding: 'utf8' }).split('\n').slice(0, -1);

  it('rings each one once, in time, also after a restart', () => {
    expect(run('add 600 Tea', 'add 60 Eggs', 'next', 'wait 59', 'wait 1', 'restart', 'wait 540', 'wait 9999', 'next')).toEqual(['added 1', 'added 2', '60', '', 'rings: Eggs', 'rings: Tea', '', 'none']);
  });

  it('says so when it is late, and nothing when it is much too late', () => {
    expect(run('add 60 Eggs', 'wait 1000')).toEqual(['added 1', 'rings: This is a little late. Eggs']);
    expect(run('add 60 Eggs', 'wait 20000')).toEqual(['added 1', '']);
  });

  it('takes away one or all, and refuses what makes no sense', () => {
    expect(run('add 60 A', 'add 70 B', 'remove 1', 'wait 100', 'add 50 C', 'remove', 'wait 100')).toEqual(['added 1', 'added 2', 'rings: B', 'added 1', '']);
    expect(run('add -5 Past', 'add 9999999 Far')).toEqual(['refused', 'refused']);
  });

  it('asks the page once for what is due, however late, and says none of it', () => {
    expect(run('orderIn 60', 'next', 'order?', 'add 100 Tea', 'wait 60', 'order?', 'order?', 'next')).toEqual(['60', 'not yet', 'added 1', '', 'due', 'not yet', '40']);
    expect(run('orderIn 60', 'restart', 'wait 99999', 'order?', 'orderIn', 'next')).toEqual(['', 'due', 'none']);
  });

  it('takes only orders that are complete', () => {
    expect(run('order {"do":"setVolume","to":50}', 'order {"do":"setVolume","to":900}', 'order {"do":"alarm","text":"","at":1}', 'order {"do":"noAlarm"}', 'order {"do":"noAlarm","id":null}', 'order {"do":"shell"}')).toEqual(['setVolume(50)', 'refused', 'refused', 'refused', 'noAlarm(nil)', 'refused']);
    expect(run('order {"do":"tell","lines":["One.",""],"aloud":false}', 'order {"do":"tell","lines":[],"aloud":true}', 'order {"do":"tell","lines":"x","aloud":true}', 'order {"do":"nextOrder","at":null}', 'order {"do":"nextOrder"}')).toEqual(['tell(lines: ["One."], aloud: false)', 'refused', 'refused', 'nextOrder(nil)', 'refused']);
    expect(['fine', 'none']).toContain(run('level')[0]);
  });
});
