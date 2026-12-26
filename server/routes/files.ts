import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { randomUUID } from 'node:crypto';
import { basename, dirname, isNote, join, safeTitle } from '../../shared/paths.ts';
import { badRequest, HttpError, notFound, type Router } from '../http.ts';
import { cleanPath } from '../vault.ts';

/** File types the browser may show. Everything else downloads, so a file can never run as a page. */
const SHOWN: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
};

const MAX_UPLOAD = 50 * 1024 * 1024;

export default (router: Router): Router =>
  router
    // Pictures and other files that notes use.
    .get('/api/files/*', async (req, res, { vault, notebook, settings }) => {
      const asked = cleanPath(req.params['*']);
      if (isNote(asked)) throw badRequest('Read notes at /api/notes.');
      const from = req.url.searchParams.get('from');
      // ![[logo.png]] names a file without its folder, as in Obsidian. The nearest one wins.
      const folders = from === null ? [] : [dirname(from), settings.value.folders.files, ...notebook.folders];
      let path = asked;
      let full = await vault.locate(path);
      let stat = await fs.stat(full).catch(() => null);
      for (const folder of folders) {
        if (stat?.isFile()) break;
        path = cleanPath(join(folder, asked));
        full = await vault.locate(path);
        stat = await fs.stat(full).catch(() => null);
      }
      if (!stat?.isFile()) throw notFound(`"${basename(asked)}" is not in the vault.`);
      const type = SHOWN[nodePath.extname(path).slice(1).toLowerCase()];
      const etag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
      res.setHeader('etag', etag);
      res.setHeader('cache-control', 'private, no-cache');
      if (req.raw.headers['if-none-match'] === etag) {
        res.writeHead(304).end();
        return;
      }
      // Scripts inside an SVG stay switched off.
      res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
      if (!type) res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(basename(path))}`);
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.raw.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      if (range && start > end) throw new HttpError(416, 'bad_range', 'That part of the file does not exist.');
      res.writeHead(range ? 206 : 200, {
        'content-type': type ?? 'application/octet-stream',
        'content-length': end - start + 1,
        'accept-ranges': 'bytes',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${stat.size}` } : {}),
      });
      if (stat.size === 0) res.end();
      else createReadStream(full, { start, end }).on('error', () => res.destroy()).pipe(res);
    })

    // Pasted or dropped files go to the files folder and get a free name.
    .post('/api/files', async (req, _res, { vault, settings }) => {
      const wanted = req.url.searchParams.get('name') ?? '';
      const extension = nodePath.extname(wanted).toLowerCase();
      if (!/^\.[a-z\d]{1,8}$/.test(extension) || extension === '.md') throw badRequest('That kind of file cannot be added here.');
      const title = safeTitle(basename(wanted).slice(0, -extension.length), 'File');
      const bytes = await req.bytes(MAX_UPLOAD);
      const folder = settings.value.folders.files;
      await vault.createFolder(folder);
      for (let n = 1; ; n++) {
        const path = join(folder, `${n === 1 ? title : `${title} ${n}`}${extension}`);
        const full = await vault.locate(path);
        const temporary = nodePath.join(nodePath.dirname(full), `.${randomUUID()}.tmp`);
        try {
          await fs.writeFile(temporary, bytes, { flag: 'wx' });
          // link() fails when the name is taken, so nothing is ever overwritten.
          await fs.link(temporary, full);
          return { path };
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        } finally {
          await fs.rm(temporary, { force: true });
        }
      }
    });
