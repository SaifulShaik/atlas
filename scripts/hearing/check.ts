/**
 * Whether Atlas hears its name with music, a television or other people around, and stays quiet when nobody calls.
 *   npm run check:hearing [kind]
 * It takes about two minutes, plays nothing and opens no microphone. It needs macOS 26 and Apple's speech model.
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import { promisify } from 'node:util';
import { makeScenes, type Scene } from './scenes.ts';

const dir = mkdtempSync(nodePath.join(os.tmpdir(), 'atlas-hearing-'));
const mac = nodePath.join(import.meta.dirname, '../../desktop/mac');
try {
  const program = nodePath.join(dir, 'wake');
  execFileSync('swiftc', ['-O', '-swift-version', '5', ...['Wake', 'Voice', 'Ear', 'Sound', 'Mouth', 'HumanVoice', 'Line', 'check/wake/main'].map((name) => nodePath.join(mac, `${name}.swift`)), '-o', program], { stdio: 'pipe' });
  const only = process.argv[2] ?? '';
  const queue = makeScenes(dir).filter(({ kind }) => kind.includes(only));
  const results = new Map<string, { good: number; bad: string[] }>();
  const delays: number[] = [];
  const work = async (): Promise<void> => {
    for (let scene: Scene | undefined; (scene = queue.shift()); ) {
      const { stdout } = await promisify(execFile)(program, ['--quiet=3', scene.file], { timeout: 90_000 });
      const answers = [...stdout.matchAll(/woke: "(.*)" (\d+) ms/g)];
      delays.push(...answers.map((answer) => Number(answer[2])));
      const result = results.get(scene.kind) ?? { good: 0, bad: [] };
      if (answers.length === (scene.isCall ? 1 : 0)) result.good++;
      else result.bad.push(scene.voice);
      results.set(scene.kind, result);
    }
  };
  // Every scene takes as long as it sounds, and most of that is waiting.
  await Promise.all(Array.from({ length: 12 }, work));
  for (const [kind, { good, bad }] of [...results].sort()) console.log(`${kind.padEnd(16)} ${good} of ${good + bad.length}${bad.length ? `  not ${bad.join(', ')}` : ''}`);
  const all = [...results.values()];
  console.log(`\n${all.reduce((sum, { good }) => sum + good, 0)} of ${all.reduce((sum, { good, bad }) => sum + good + bad.length, 0)}. An answer begins ${delays.sort((a, b) => a - b)[delays.length >> 1] ?? '-'} ms after the last word, usually.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
