import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { configDir } from '../config.ts';
import { badRequest } from '../http.ts';

/** How a folder lies to another one: the same, inside it, or around it. */
export type Relation = 'same' | 'inside' | 'around';

interface Place {
  /** Real path. What does not exist yet is added as it was written. */
  path: string;
  exists: boolean;
  /** The folder itself, if it exists, and every folder above it. Known by its number on the disk, not by its name. */
  marks: string[];
}

const fold = (path: string): string => path.normalize('NFC').toLowerCase();

async function mark(path: string): Promise<string | null> {
  const stat = await fs.stat(path, { bigint: true }).catch(() => null);
  if (!stat) return null;
  // Some drives do not number their folders.
  return stat.ino ? `${stat.dev}:${stat.ino}` : fold(path);
}

async function placeOf(folder: string): Promise<Place> {
  let known = nodePath.resolve(folder);
  const missing: string[] = [];
  let real: string | null;
  while (!(real = await fs.realpath(known).catch(() => null))) {
    const parent = nodePath.dirname(known);
    if (parent === known) break;
    missing.unshift(nodePath.basename(known));
    known = parent;
  }
  const marks: string[] = [];
  for (let at = real ?? known; ; at = nodePath.dirname(at)) {
    const one = await mark(at);
    if (one) marks.push(one);
    if (nodePath.dirname(at) === at) break;
  }
  return { path: nodePath.join(real ?? known, ...missing), exists: !missing.length && real !== null, marks };
}

/**
 * Compares two folders by what they are on the disk. So a link, another letter case or another way to write
 * a name cannot make one folder look like two.
 */
export async function relationOf(folder: string, other: string): Promise<Relation | null> {
  const [mine, theirs] = await Promise.all([placeOf(folder), placeOf(other)]);
  if (mine.exists && theirs.exists && mine.marks[0] === theirs.marks[0]) return 'same';
  if (theirs.exists && mine.marks.includes(theirs.marks[0]!)) return 'inside';
  if (mine.exists && theirs.marks.includes(mine.marks[0]!)) return 'around';
  if (mine.exists || theirs.exists) return null;
  // Neither is there right now, such as on a drive that is not connected. Then only the names are left.
  const [a, b] = [fold(mine.path), fold(theirs.path)];
  if (a === b) return 'same';
  if (a.startsWith(b + nodePath.sep)) return 'inside';
  return b.startsWith(a + nodePath.sep) ? 'around' : null;
}

/** "~/Atlas" as a full path. */
export const expandHome = (folder: string): string => folder.replace(/^~(?=$|[/\\])/, os.homedir());

/** Reads a folder someone typed. */
export function readFolder(input: unknown): string {
  const folder = typeof input === 'string' ? expandHome(input.trim()) : '';
  if (!folder) throw badRequest('Say which folder to use.');
  if (folder.length > 1000 || folder.includes('\0')) throw badRequest('That folder cannot be used.');
  if (!nodePath.isAbsolute(folder)) throw badRequest('Write the whole path, such as "~/Atlas Personal".');
  return nodePath.resolve(folder);
}

/** Why a folder is a bad place for a workspace, or null. */
export async function oddPlace(folder: string): Promise<string | null> {
  const home = await relationOf(folder, os.homedir());
  if (home === 'same' || home === 'around') return 'That folder holds everything you have. Choose a folder of its own, such as "~/Atlas Personal".';
  const { path } = await placeOf(folder);
  if (nodePath.dirname(path) === path) return 'That is a whole disk. Choose a folder on it.';
  if (await relationOf(folder, configDir())) return 'Atlas keeps its own list there. Choose another folder.';
  if (path.split(nodePath.sep).some((part) => part.startsWith('.'))) return 'That folder is hidden, and programs keep their own files in such places. Choose another one.';
  return null;
}
