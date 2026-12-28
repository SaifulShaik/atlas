import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

it.skipIf(process.platform !== 'darwin')('a Mac that waits for "Hey Siri" is not in a call', { timeout: 180_000 }, async () => {
  const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-wake-'));
  try {
    const main = nodePath.join(dir, 'main.swift');
    await fs.writeFile(main, 'print(["com.apple.CoreSpeech", "com.apple.siri.x", "us.zoom.xos", "com.apple.FaceTime", "com.apple.avconferenced", ""].map(OtherMicrophones.isPerhapsCall))');
    const files = ['Wake', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Line'].map((name) => nodePath.join(PROJECT, `desktop/mac/${name}.swift`));
    execFileSync('swiftc', ['-swift-version', '5', ...files, main, '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
    expect(execFileSync(nodePath.join(dir, 'check'), { encoding: 'utf8' }).trim()).toBe('[false, false, true, true, true, true]');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
