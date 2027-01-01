import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Check } from '../shared/talk/checkup.ts';
import type { City } from '../shared/outside.ts';
import { claudeStatus } from './claude.ts';
import { weatherIn } from './world/outside.ts';

/** A full disk or a folder without permission shows up here, and not when somebody has just written something. */
async function canWrite(vault: string): Promise<boolean> {
  const file = nodePath.join(vault, '.atlas', `check-${randomUUID()}.tmp`);
  try {
    await fs.mkdir(nodePath.dirname(file), { recursive: true });
    await fs.writeFile(file, 'x', { flag: 'wx' });
    return true;
  } catch {
    return false;
  } finally {
    await fs.rm(file, { force: true }).catch(() => {});
  }
}

/** What this side can see. It asks Claude for nothing that costs tokens. */
export async function checkup(vault: string, city: City | null): Promise<Check[]> {
  const [claude, isWritable, weather] = await Promise.all([claudeStatus(), canWrite(vault), city && weatherIn(city).then(() => true, () => false)]);
  return [
    claude.problem ? { name: 'Claude', state: 'broken', text: claude.problem } : { name: 'Claude', state: 'works', text: `Claude Code ${claude.version ?? ''} is signed in.`.replace('  ', ' ') },
    isWritable ? { name: 'Your notes', state: 'works', text: 'Atlas can write in your folder.' } : { name: 'Your notes', state: 'broken', text: "I can't write into your notes folder. Check that the disk is not full and that you may change the folder." },
    weather === null ? { name: 'Weather', state: 'off', text: 'Say "my city is" and its name to switch it on.' } : weather ? { name: 'Weather', state: 'works', text: 'The weather can be reached.' } : { name: 'Weather', state: 'broken', text: "I can't reach the weather. Check your internet connection." },
  ];
}
