import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { addDays, daysBetween, fromDay, toDay } from '../shared/dates.ts';
import { settleDemoRuns } from './starter.ts';

/** The demo notes are written as if today were this day. Copies are moved to the real today. */
export const DEMO_DAY = '2026-03-04';

const DAY = /\b\d{4}-\d{2}-\d{2}\b/g;

/**
 * Copies the demo company to a temporary folder and shifts every date,
 * so tasks are due this week and "edited yesterday" is true whenever you open it.
 */
export async function makeDemoVault(source: string, today = toDay(new Date())): Promise<string> {
  const target = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-demo-'));
  const shift = daysBetween(DEMO_DAY, today);
  const move = (text: string): string => text.replace(DAY, (day) => addDays(day, shift));
  const noon = fromDay(today).getTime() + 12 * 3_600_000;
  const latest = Math.min(Date.now(), noon);

  const copy = async (folder: string): Promise<void> => {
    await fs.mkdir(nodePath.join(target, folder), { recursive: true });
    for (const entry of await fs.readdir(nodePath.join(source, folder), { withFileTypes: true })) {
      const from = nodePath.join(folder, entry.name);
      if (entry.isDirectory()) {
        await copy(from);
        continue;
      }
      if (entry.name === '.DS_Store') continue;
      const to = nodePath.join(target, move(from));
      if (!/\.(?:md|json)$/.test(entry.name)) {
        await fs.copyFile(nodePath.join(source, from), to);
        continue;
      }
      await fs.writeFile(to, move(await fs.readFile(nodePath.join(source, from), 'utf8')));
      if (!entry.name.endsWith('.md')) continue;
      // Spread the edit times over about two months, more of them recent.
      const hash = createHash('md5').update(from).digest();
      const spread = hash.readUInt32BE(0) / 2 ** 32;
      const named = entry.name.match(DAY)?.[0];
      const edited = named ? fromDay(addDays(named, shift)).getTime() + 17 * 3_600_000 : latest - spread ** 2.4 * 62 * 86_400_000;
      const time = new Date(Math.min(edited, latest));
      // Most notes were written some time before their last edit. Only a Mac can store that day.
      const written = new Date(time.getTime() - (named ? 0 : (hash.readUInt32BE(4) / 2 ** 32) ** 2 * 40 * 86_400_000));
      await fs.utimes(to, written, written);
      await fs.utimes(to, time, time);
    }
  };
  await copy('');
  await settleDemoRuns(target, latest);
  return target;
}
