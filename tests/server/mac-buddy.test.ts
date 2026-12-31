import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';

/** The little figure of the Mac app. It never comes on the screen here. */
describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('the figure beside other apps', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-buddy-'));
    const mac = nodePath.join(PROJECT, 'desktop/mac');
    const files = ['Buddy', 'Sprite', 'Bridge', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Power', 'Line', 'check/buddy/main'].map((name) => nodePath.join(mac, `${name}.swift`));
    execFileSync(SWIFT, ['-swift-version', '5', ...files, '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const run = (...lines: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), { input: `${lines.join('\n')}\n`, encoding: 'utf8' }).split('\n').slice(0, -1);

  it('stays where it is while its words come and go, and never leaves the screen', () => {
    // At the top right the words are to the left and grow down. The figure keeps its right and its upper edge.
    expect(run('place 1352 770 0', 'place 1352 770 1')).toEqual(['1352 770 78x90 left down', '1044 480 386x380 left down']);
    expect(run('place 10 60 0', 'place 10 60 1')).toEqual(['10 60 78x90 right up', '10 60 386x380 right up']);
    expect(run('place 5000 5000 0', 'place -300 -300 0')).toEqual(['1362 780 78x90 left down', '0 50 78x90 right up']);
  });

  it('takes only orders that it knows', () => {
    expect(run('order {"do":"mode","mode":"talk"}', 'order {"do":"mode","mode":"huge"}', 'order {"do":"shell"}', 'order {}', 'order {"do":"window"}')).toEqual(['mode talk', 'refused', 'refused', 'refused', 'window']);
  });

  it('shows how the conversation goes', () => {
    expect(run('hear {"kind":"state","state":"resting"}', 'open', 'hear {"kind":"state","state":"listening"}', 'hear {"kind":"words","text":"Open my"}', 'hear {"kind":"turn","text":"Open my calendar"}', 'hear {"kind":"state","state":"thinking"}', 'hear {"kind":"state","state":"speaking"}')).toEqual(['calm ', 'open', 'listening ', 'listening Open my', 'listening ', 'thinking ', 'speaking ']);
  });

  it('gives typed words to the page, and nothing when there are none', () => {
    expect(run('open', 'submit', 'draft  Call Mum ', 'submit')).toEqual(['open', 'left ', 'draft', 'tells say Call Mum', 'left ']);
  });

  it('folds up when nobody goes on, but not in the middle of something', () => {
    expect(run('open', 'wait 0.6')).toEqual(['open', 'tells close ', 'closed']);
    expect(run('open', 'hear {"kind":"state","state":"listening"}', 'wait 0.6')).toEqual(['open', 'listening ', 'open']);
    expect(run('open', 'draft Half a', 'wait 0.6')).toEqual(['open', 'draft', 'open']);
    expect(run('order {"do":"show","step":"Reading"}', 'wait 0.6')).toEqual(['shows', 'open']);
    // The page is done, and the last words stay for a moment.
    expect(run('order {"do":"show","atlas":"Bye."}', 'order {"do":"close"}', 'wait 0.1', 'wait 0.3')).toEqual(['shows', 'closes', 'open', 'closed']);
  });

  it('hands over to the window, and stays away when nobody wants it', () => {
    expect(run('open', 'click window', 'wait 0')).toEqual(['open', 'tells window ', 'window', 'clicked', 'closed']);
    expect(run('order {"do":"mode","mode":"never"}', 'open', 'order {"do":"show","atlas":"Hi"}', 'wait 0')).toEqual(['mode never', 'closed', 'shows', 'closed']);
  });

  it('draws every pose', () => expect(run('sprites')).toEqual(['drawn']));
});
