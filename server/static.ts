import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import nodePath from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Tells the page which workspace it is for, and whether a phone asked. Ids are plain letters and digits. */
export const forWorkspace = (html: string, id: string, phone = false): string =>
  html.replace('name="atlas-workspace" content=""', `name="atlas-workspace" content="${id}"`).replace('name="atlas-phone" content=""', `name="atlas-phone" content="${phone ? 'yes' : ''}"`);

/** Sends the built app. Every address without a file ending gets the app itself, which picks the view. */
export async function sendStatic(root: string, workspace: string, req: IncomingMessage, res: ServerResponse, phone = false): Promise<void> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  // Note addresses end in ".md", and they open the app.
  const isPage = !/\.[a-z\d]+$/i.test(pathname) || /\.md$/i.test(pathname);
  const file = nodePath.join(root, isPage ? 'index.html' : nodePath.normalize(pathname));
  const stat = file.startsWith(root + nodePath.sep) ? await fs.stat(file).catch(() => null) : null;
  if (!stat?.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  if (isPage) {
    const html = Buffer.from(forWorkspace(await fs.readFile(file, 'utf8'), workspace, phone));
    // Never from a cache: the back button would bring a page of a workspace that is closed.
    res.writeHead(200, { 'content-type': TYPES['.html'], 'content-length': html.length, 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : html);
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[nodePath.extname(file)] ?? 'application/octet-stream',
    'content-length': stat.size,
    // Files in /assets have a hash in their name, so they never change.
    'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
