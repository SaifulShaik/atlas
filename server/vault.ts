import { createHash, randomUUID } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { badRequest, conflict, HttpError, notFound } from './http.ts';
import { basename, dirname, isNote, titleProblem, titleOf } from '../shared/paths.ts';

/** Everything Atlas keeps for itself lives here. Dot folders never count as notes. */
export const APP_DIR = '.atlas';
const SKIP = new Set(['node_modules']);
const MAX_NOTE = 5 * 1024 * 1024;

export const revOf = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex').slice(0, 16);

export interface DiskNote {
  content: string;
  rev: string;
  created: number;
  modified: number;
}

export interface DiskEntry {
  path: string;
  size: number;
  modified: number;
}

/** Checks a path from the browser and returns it in one standard form. */
export function cleanPath(input: unknown): string {
  if (typeof input !== 'string' || !input || input.length > 1000) throw badRequest('Give a path inside the vault.');
  const path = input.normalize('NFC');
  const parts = path.split('/');
  const unsafe =
    path.includes('\0') ||
    path.includes('\\') ||
    nodePath.isAbsolute(path) ||
    /^[a-z]:/i.test(path) ||
    parts.some((part) => part === '' || part.startsWith('.') || part.trim() !== part);
  if (unsafe) throw badRequest('That path is not allowed.');
  return path;
}

export function cleanNotePath(input: unknown): string {
  const path = cleanPath(input);
  if (!isNote(path)) throw badRequest('Notes end in ".md".');
  return path;
}

/** Stricter check for paths Atlas is about to create. */
export function cleanNewPath(input: unknown): string {
  const path = cleanNotePath(input);
  const problem = titleProblem(titleOf(path)) ?? dirname(path).split('/').filter(Boolean).map(titleProblem).find(Boolean);
  if (problem) throw badRequest(problem);
  return path;
}

/**
 * A vault can come from somebody else. If its hidden folder or something in it were a link, Atlas would
 * write its own files wherever that link leads, for example over the settings of another program.
 */
async function refuseLinks(root: string): Promise<void> {
  const own = nodePath.join(root, APP_DIR);
  const inside = (await fs.readdir(own).catch(() => [])).map((name) => nodePath.join(own, name));
  for (const path of [own, ...inside]) {
    const stat = await fs.lstat(path).catch(() => null);
    if (stat?.isSymbolicLink()) throw new Error(`"${nodePath.relative(root, path)}" in this notes folder is a link to another place. Atlas keeps its own files there and does not follow links. Remove the link, then start Atlas again.`);
  }
}

export class Vault {
  /** Real path on disk, with symbolic links resolved. */
  readonly root: string;

  private constructor(root: string) {
    this.root = root;
  }

  static async open(dir: string): Promise<Vault> {
    await fs.mkdir(dir, { recursive: true });
    const root = await fs.realpath(dir);
    await fs.access(root, constants.R_OK | constants.W_OK);
    await refuseLinks(root);
    await fs.mkdir(nodePath.join(root, APP_DIR), { recursive: true });
    return new Vault(root);
  }

  appPath(...parts: string[]): string {
    return nodePath.join(this.root, APP_DIR, ...parts);
  }

  /** Full path of a checked relative path. Refuses links that lead out of the vault. */
  async locate(path: string): Promise<string> {
    const full = nodePath.join(this.root, ...path.split('/'));
    let probe = full;
    for (;;) {
      try {
        const real = await fs.realpath(probe);
        if (real !== this.root && !real.startsWith(this.root + nodePath.sep)) {
          throw new HttpError(403, 'outside', 'That path leads outside the vault.');
        }
        return full;
      } catch (error) {
        if (!isMissing(error)) throw error;
        const parent = nodePath.dirname(probe);
        if (parent === probe) throw error;
        probe = parent;
      }
    }
  }

  /** Lists notes and folders. Unreadable folders are skipped, not fatal. */
  async scan(): Promise<{ notes: DiskEntry[]; folders: string[] }> {
    const notes: DiskEntry[] = [];
    const folders: string[] = [];
    const walk = async (folder: string): Promise<void> => {
      const entries = await fs.readdir(nodePath.join(this.root, folder), { withFileTypes: true }).catch(() => []);
      await Promise.all(
        entries.map(async (entry) => {
          if (entry.name.startsWith('.') || SKIP.has(entry.name)) return;
          const path = folder ? `${folder}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            folders.push(path.normalize('NFC'));
            await walk(path);
          } else if (entry.isFile() && isNote(entry.name) && !isInstructionFile(path)) {
            const stat = await fs.stat(nodePath.join(this.root, path)).catch(() => null);
            if (stat) notes.push({ path: path.normalize('NFC'), size: stat.size, modified: stat.mtimeMs });
          }
        }),
      );
    };
    await walk('');
    folders.sort((a, b) => a.localeCompare(b));
    return { notes, folders };
  }

  async read(path: string): Promise<DiskNote> {
    const full = await this.locate(path);
    let stat: Stats;
    try {
      stat = await fs.stat(full);
      if (!stat.isFile()) throw notFound(`"${titleOf(path)}" is not a note.`);
      if (stat.size > MAX_NOTE) throw new HttpError(413, 'too_big', `"${titleOf(path)}" is larger than 5 MB.`);
      const bytes = await fs.readFile(full);
      return { content: bytes.toString('utf8').replace(/^\uFEFF/, ''), rev: revOf(bytes), ...times(stat) };
    } catch (error) {
      if (isMissing(error)) throw notFound(`"${titleOf(path)}" is no longer there.`);
      throw error;
    }
  }

  async exists(path: string): Promise<boolean> {
    return fs.stat(await this.locate(path)).then(() => true, () => false);
  }

  /** Writes to a temporary file first, so a crash never leaves half a note behind. */
  async write(path: string, content: string): Promise<DiskNote> {
    const bytes = Buffer.from(content, 'utf8');
    if (bytes.length > MAX_NOTE) throw new HttpError(413, 'too_big', 'A note can be up to 5 MB.');
    const full = await this.locate(path);
    await fs.mkdir(nodePath.dirname(full), { recursive: true });
    const old = await fs.stat(full).catch(() => null);
    const temporary = nodePath.join(nodePath.dirname(full), `.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, bytes, { mode: old ? old.mode & 0o777 : 0o644, flag: 'wx' });
      if (old && process.platform === 'darwin') {
        // The new file takes over the day the note was first written. A Mac moves that day back together with an older edit time.
        // Some disks cannot do this. The text matters more than its date.
        const now = new Date();
        await fs.utimes(temporary, old.birthtime, old.birthtime).catch(() => {});
        await fs.utimes(temporary, now, now).catch(() => {});
      }
      await fs.rename(temporary, full);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    return { content, rev: revOf(bytes), ...times(await fs.stat(full)) };
  }

  async create(path: string, content: string): Promise<DiskNote> {
    const full = await this.locate(path);
    await fs.mkdir(nodePath.dirname(full), { recursive: true });
    try {
      await fs.writeFile(full, content, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken(path);
      throw error;
    }
    return { content, rev: revOf(content), ...times(await fs.stat(full)) };
  }

  async createFolder(path: string): Promise<void> {
    await fs.mkdir(await this.locate(path), { recursive: true });
  }

  /** Removes a folder that holds nothing. A folder with anything in it stays. */
  async removeFolder(path: string): Promise<void> {
    const full = await this.locate(path);
    const names = await fs.readdir(full).catch((error: unknown) => {
      throw isMissing(error) ? notFound(`The folder "${basename(path)}" is no longer there.`) : error;
    });
    // The Mac leaves this file in every folder it has shown.
    const rest = names.filter((name) => name !== '.DS_Store');
    if (rest.length) {
      throw conflict('not_empty', `"${basename(path)}" still holds ${rest.length === 1 ? `"${rest[0]}"` : `${rest.length} files or folders`}. Move them first.`);
    }
    await fs.rm(nodePath.join(full, '.DS_Store'), { force: true });
    await fs.rmdir(full);
  }

  /** Moves a note or a folder. Never overwrites, but allows changing only upper and lower case. */
  async move(from: string, to: string): Promise<void> {
    const source = await this.locate(from);
    const target = await this.locate(to);
    const before = await fs.stat(source).catch(() => null);
    if (!before) throw notFound(`"${titleOf(from)}" is no longer there.`);
    const existing = await fs.stat(target).catch(() => null);
    if (existing && !(existing.ino === before.ino && existing.dev === before.dev)) throw taken(to);
    await fs.mkdir(nodePath.dirname(target), { recursive: true });
    await fs.rename(source, target);
  }

  /** Moves a note to .atlas/trash. Returns a ticket that `restore` accepts. */
  async trash(path: string): Promise<string> {
    const source = await this.locate(path);
    const ticket = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const folder = this.appPath('trash', ticket);
    await fs.mkdir(folder, { recursive: true });
    try {
      await fs.rename(source, nodePath.join(folder, basename(path)));
    } catch (error) {
      await fs.rm(folder, { recursive: true, force: true });
      if (isMissing(error)) throw notFound(`"${titleOf(path)}" is no longer there.`);
      throw error;
    }
    await fs.writeFile(nodePath.join(folder, 'from.json'), JSON.stringify({ path }));
    return ticket;
  }

  async restore(ticket: string): Promise<string> {
    if (!/^\d+-[0-9a-f]{8}$/.test(ticket)) throw badRequest('That note cannot be restored.');
    const folder = this.appPath('trash', ticket);
    const record = await fs.readFile(nodePath.join(folder, 'from.json'), 'utf8').catch(() => null);
    if (!record) throw notFound('That note is no longer in the trash.');
    const path = cleanNotePath((JSON.parse(record) as { path: string }).path);
    if (await this.exists(path)) throw taken(path);
    const target = await this.locate(path);
    await fs.mkdir(nodePath.dirname(target), { recursive: true });
    await fs.rename(nodePath.join(folder, basename(path)), target);
    await fs.rm(folder, { recursive: true, force: true });
    return path;
  }
}

/** Files that tell AI tools how to work here. They are not notes. */
const isInstructionFile = (path: string): boolean => /^(?:CLAUDE|AGENTS|GEMINI)\.md$/i.test(path);

const isMissing = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');

const taken = (path: string): HttpError =>
  conflict('exists', `There is already a note called "${titleOf(path)}" in ${dirname(path) || 'the top folder'}.`);

const times = (stat: Stats): { created: number; modified: number } => ({
  // Some file systems do not record a creation time.
  created: Math.round(stat.birthtimeMs > 0 ? Math.min(stat.birthtimeMs, stat.mtimeMs) : stat.mtimeMs),
  modified: Math.round(stat.mtimeMs),
});
