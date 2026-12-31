import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

const SWIFT = '/usr/bin/swiftc';

describe.skipIf(process.platform !== 'darwin' || !existsSync(SWIFT))('hearing "Hey Atlas"', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-wake-'));
    const files = ['Wake', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Line', 'check/words/main'].map((name) => nodePath.join(PROJECT, `desktop/mac/${name}.swift`));
    execFileSync(SWIFT, ['-swift-version', '5', ...files, '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
  }, 180_000);
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const ask = (what: string, lines: string[]): string[] => execFileSync(nodePath.join(dir, 'check'), [what], { input: `${lines.join('\n')}\n`, encoding: 'utf8' }).replace(/\n$/, '').split('\n');
  /** The sentences that count as a call. */
  const calls = (lines: string[]): string[] => ask('words', lines).flatMap((rest, i) => (rest === '-' ? [] : lines[i]!));

  it('knows its name, however the Mac wrote it down', () => {
    const all = ['Hey Atlas', 'Hey, Atlas, what is next?', 'Pay Atlas, what is next', 'Kate Atlas opened my calendar', 'Hey Edlas what', 'antlers, What is next', 'Hey, Atl', 'Atlas, open my calendar', 'Atlas open Chrome', "Hey at last what's next", 'hey ad las', 'Okay Atlas', 'um hey atlas', 'A address what is next', 'Hey Adas', 'Hey Aglas'];
    expect(calls(all)).toEqual(all);
  });

  it('hears it in the middle of things, and takes only what comes after it', () => {
    expect(ask('words', ['Yeah I will do that later. Hey Atlas, open my mail.', 'I was just going to say hey atlas open my mail', 'Hey Alice, hey Atlas. Hey Atlas, open my mail', 'Hey Atlas!'])).toEqual(['> open my mail', '> open my mail', '> open my mail', '> ']);
  });

  it('stays quiet when people talk to each other', () => {
    expect(
      calls(['At last we finished.', 'The Atlas mountains are in Morocco', 'I have an atlas at home. Hey, at least it is warm.', "Hey Alice, what's up", 'Hey, I read the address', 'They play Atlas Shrugged', 'Hi Alex, how are you', "Okay, let's go", 'Hey angel', 'Address the letter to me', 'The outlets are open', 'Hey, English is hard', "Hey, that's what I said", 'alas what can we do', 'Hello Ellis', 'Hey, at last we agree on something', 'Hey, at last, we agree', 'ok add less sugar', 'I hate Atlas']),
    ).toEqual([]);
  });

  it('learns how somebody says it, but nothing that everybody says all day', () => {
    expect(ask('words', ['He and this, what is next', 'He and this, what is next\the and this', 'So he and this other man\the and this'])).toEqual(['-', '> what is next', '-']);
    expect(ask('spell', ['He, and this.', 'Hey Appleos', 'Hey what', 'Okay', 'Hey', 'I think we should go home now', ''])).toEqual(['he and this', 'hey appleos', '-', '-', '-', '-', '-']);
  });

  it('rests in a call, but not because an app keeps a microphone open', () => {
    expect(ask('calls', ['us.zoom.xos', 'com.apple.FaceTime', 'com.apple.avconferenced', 'com.google.Chrome.helper', 'com.apple.CoreSpeech', 'com.apple.siri.x', 'com.example.dictation'])).toEqual(['true', 'true', 'true', 'true', 'false', 'false', 'false']);
  });

  it('opens the microphone again when it went silent, and only then', () => {
    expect(ask('mend', [])).toEqual(['opened 2']);
  }, 20_000);
});
