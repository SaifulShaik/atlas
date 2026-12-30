import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { wordsOf } from './guard.ts';

/** How to take one change back. */
type Step = { path: string; copy: string | null; after?: string } | { from: string; to: string };

const root = (): string => nodePath.join(os.tmpdir(), 'atlas-undo');
const kept = new Map<string, Step[]>();
const there = (path: string): Promise<boolean> => fs.lstat(path).then(() => true, () => false);
const sumOf = (path: string): Promise<string> => fs.readFile(path).then((bytes) => createHash('sha256').update(bytes).digest('hex'), () => '');
const full = (path: string): string => nodePath.resolve(os.homedir(), path.replace(/^~(?=\/|$)/, os.homedir()));

/** Keeps every file the way it was before a job touches it, until Atlas is closed. */
export class Before {
  readonly id = randomUUID();
  readonly #steps: Step[] = [];

  get count(): number {
    return this.#steps.length;
  }

  async keep(tool: string, input: Record<string, unknown>): Promise<void> {
    if (tool === 'Edit' || tool === 'Write') {
      const path = full(String(input.file_path));
      if (this.#steps.some((step) => 'path' in step && step.path === path)) return;
      const folder = nodePath.join(root(), this.id);
      await fs.mkdir(folder, { recursive: true, mode: 0o700 });
      const copy = nodePath.join(folder, String(this.#steps.length));
      const had = await there(path);
      if (had) await fs.copyFile(path, copy);
      this.#steps.push({ path, copy: had ? copy : null });
    } else if (tool === 'Bash') {
      const [name, ...rest] = wordsOf(String(input.command)) ?? [];
      if (name !== 'mv') return;
      const places = rest.filter((one) => !one.startsWith('-')).map(full);
      const target = places.pop()!;
      const isFolder = await fs.stat(target).then((stat) => stat.isDirectory(), () => false);
      for (const from of places) {
        const to = isFolder ? nodePath.join(target, nodePath.basename(from)) : target;
        // With something there already, mv -n does nothing, and so there is nothing to take back.
        if (!(await there(to))) this.#steps.push({ from, to });
      }
    }
  }

  async close(): Promise<void> {
    for (const step of this.#steps) if ('path' in step) step.after = await sumOf(step.path);
    if (this.#steps.length) kept.set(this.id, this.#steps);
  }
}

/** Puts files back, unless somebody has changed them since. A new file goes to the Trash of Atlas, which is the same folder. Returns what could not be done. */
export async function takeBack(id: string): Promise<string[]> {
  const steps = kept.get(id);
  if (!steps) return ['Atlas does not remember this any more.'];
  kept.delete(id);
  const failed: string[] = [];
  for (const step of steps.toReversed()) {
    try {
      if ('from' in step) {
        if (await there(step.from)) throw new Error('taken');
        if (await there(step.to)) await fs.rename(step.to, step.from);
      } else if ((await sumOf(step.path)) !== step.after) throw new Error('changed since');
      else if (step.copy) await fs.copyFile(step.copy, step.path);
      else if (await there(step.path)) {
        await fs.mkdir(nodePath.join(root(), id), { recursive: true });
        await fs.copyFile(step.path, nodePath.join(root(), id, `new-${nodePath.basename(step.path)}`));
        await fs.rm(step.path);
      }
    } catch {
      failed.push(nodePath.basename('from' in step ? step.from : step.path));
    }
  }
  return failed;
}
