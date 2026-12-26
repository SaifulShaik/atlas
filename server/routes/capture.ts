import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, freePath, inFolder, isNote, titleOf } from '../../shared/paths.ts';
import type { NoteMeta, NotePath } from '../../shared/types.ts';
import { badRequest, HttpError, type Router } from '../http.ts';
import { cleanNewPath, cleanPath, type Vault } from '../vault.ts';

const MOST = 500;
const KEYS = 5000;

const list = (value: unknown, what: string): unknown[] => {
  if (!Array.isArray(value) || value.length > MOST) throw badRequest(`Send up to ${MOST} ${what} at a time.`);
  return value;
};

/** Loose ends the founder chose to leave. The list lives in the vault, so it follows the notes to another browser or computer. */
function readLeft(vault: Vault): string[] {
  try {
    const saved: unknown = JSON.parse(readFileSync(vault.appPath('tidy.json'), 'utf8'));
    const left = (saved as { left?: unknown } | null)?.left;
    return Array.isArray(left) ? left.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export default (router: Router): Router =>
  router
    // Many notes in one go. Nothing is overwritten: a taken name gets a number. `modified` keeps the age of an old note.
    .post('/api/import', async (req, _res, { vault, notebook }): Promise<NoteMeta[]> => {
      const notes = list((await req.json<{ notes: unknown }>()).notes, 'notes').map((item) => {
        const { path, content, modified } = (item ?? {}) as Record<string, unknown>;
        if (typeof content !== 'string') throw badRequest('Every note needs a text.');
        return { path: cleanNewPath(path), content, modified: typeof modified === 'number' && modified > 0 && modified < Date.now() ? new Date(modified) : null };
      });
      const taken = new Set(notebook.list().map((note) => note.path.toLowerCase()));
      const made: NotePath[] = [];
      for (const { path, content, modified } of notes) {
        for (;;) {
          const free = freePath(dirname(path), titleOf(path), (wanted) => taken.has(wanted.toLowerCase()));
          taken.add(free.toLowerCase());
          try {
            await vault.create(free, content);
          } catch (error) {
            // A file that Atlas has not seen yet has this name. Try the next number.
            if (error instanceof HttpError && error.code === 'exists') continue;
            throw error;
          }
          if (modified) await fs.utimes(await vault.locate(free), modified, modified);
          made.push(free);
          break;
        }
      }
      await notebook.rescan();
      return made.flatMap((path) => notebook.peek(path)?.meta ?? []);
    })

    // Takes an import back: notes, and files in the files folder. What is gone already is skipped.
    .post('/api/trash', async (req, _res, { vault, notebook, settings }) => {
      const paths = list((await req.json<{ paths: unknown }>()).paths, 'files').map(cleanPath);
      if (paths.some((path) => !isNote(path) && !inFolder(path, settings.value.folders.files))) throw badRequest('Only notes and files in the files folder can go to the trash.');
      for (const path of paths) {
        await (isNote(path) ? notebook.trash(path) : vault.trash(path)).catch((error: unknown) => {
          if (!(error instanceof HttpError && error.status === 404)) throw error;
        });
      }
    })

    .get('/api/tidy', (_req, _res, { vault }) => ({ left: readLeft(vault) }))
    // Written in one step, so two quick answers cannot lose each other.
    .post('/api/tidy', async (req, _res, { vault }) => {
      const { add = [], remove = [] } = await req.json<{ add?: unknown; remove?: unknown }>();
      const [more, less] = [add, remove].map((keys) => list(keys, 'entries').filter((key): key is string => typeof key === 'string' && key.length < 1000));
      const left = [...new Set([...readLeft(vault), ...more!])].filter((key) => !less!.includes(key)).slice(-KEYS);
      const file = vault.appPath('tidy.json');
      const temporary = `${file}.${randomUUID()}.tmp`;
      writeFileSync(temporary, `${JSON.stringify({ left }, null, 2)}\n`, { flag: 'wx' });
      renameSync(temporary, file);
      return { left };
    });
