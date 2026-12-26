import type { IncomingMessage, ServerResponse } from 'node:http';
import { conflict, HttpError } from './http.ts';

/**
 * Atlas can read and change your notes, so only its own page may talk to it.
 * Any website you visit can send requests to localhost; these checks turn them away.
 *
 *  - Host must be localhost, which stops DNS rebinding.
 *  - Origin and Sec-Fetch-Site must say the request came from this page.
 *  - Changes also need a custom header, which other sites cannot send without permission.
 */
export const checkRequest = (req: IncomingMessage, { pathname }: URL, port: number): void => checkOrigin(req, pathname, ['127.0.0.1', 'localhost'].map((name) => `http://${name}:${port}`), 'Atlas only answers its own page on this computer.');

/** `pathname` is the one that also finds the route. `homes` are the addresses this server has, such as "http://localhost:4317". */
export function checkOrigin(req: IncomingMessage, pathname: string, homes: string[], words: string): void {
  const refuse = (): HttpError => new HttpError(403, 'forbidden', words);

  if (!homes.some((home) => home.endsWith(`//${(req.headers.host ?? '').toLowerCase()}`))) throw refuse();

  if (!pathname.startsWith('/api/')) return;

  const { origin } = req.headers;
  if (origin !== undefined && !homes.includes(origin)) throw refuse();

  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') throw refuse();

  const changes = req.method !== 'GET' && req.method !== 'HEAD';
  if (changes && req.headers['x-atlas'] !== '1') throw refuse();
}

export const otherWorkspace = (): HttpError => conflict('other_workspace', 'This window belongs to a workspace that is not open any more. Nothing was changed. Load the page again.');

/**
 * One workspace is open at a time, and a page belongs to the one it was made for. After a switch, a late save,
 * a yes to a draft or a second window would otherwise land in the wrong folder. So every request says which
 * workspace it means. Changes must say it. Reading without it is fine, such as when someone opens an address by hand.
 */
export function checkWorkspace(req: IncomingMessage, url: URL, open: string): void {
  const named = [req.headers['x-atlas-workspace'], ...url.searchParams.getAll('workspace')].filter((id) => id !== undefined);
  const changes = req.method !== 'GET' && req.method !== 'HEAD';
  if (named.every((id) => id === open) && (named.length || !changes)) return;
  throw otherWorkspace();
}

export function securityHeaders(res: ServerResponse, options: { dev: boolean; remoteImages: boolean }): void {
  const images = options.remoteImages ? ' https:' : '';
  const policy = [
    "default-src 'none'",
    // Vite's dev server injects small inline scripts; the real build has none.
    `script-src 'self'${options.dev ? " 'unsafe-inline'" : ''}`,
    // The editor and layout code set styles from scripts.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${images}`,
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self'${options.dev ? ' ws:' : ''}`,
    // Plugins run in an empty, sandboxed page of their own. See server/plugins/frame.ts.
    "frame-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ];
  res.setHeader('content-security-policy', policy.join('; '));
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('cross-origin-resource-policy', 'same-origin');
  res.setHeader('cross-origin-opener-policy', 'same-origin');
}
