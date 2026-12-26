import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './http.ts';

/**
 * Atlas can read and change your notes, so only its own page may talk to it.
 * Any website you visit can send requests to localhost; these checks turn them away.
 *
 *  - Host must be localhost, which stops DNS rebinding.
 *  - Origin and Sec-Fetch-Site must say the request came from this page.
 *  - Changes also need a custom header, which other sites cannot send without permission.
 */
export function checkRequest(req: IncomingMessage, port: number): void {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const refuse = (): HttpError => new HttpError(403, 'forbidden', 'Atlas only answers its own page on this computer.');

  if (!hosts.includes((req.headers.host ?? '').toLowerCase())) throw refuse();

  const isApi = (req.url ?? '').startsWith('/api/');
  if (!isApi) return;

  const { origin } = req.headers;
  if (origin !== undefined && !hosts.some((host) => origin === `http://${host}`)) throw refuse();

  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') throw refuse();

  const changes = req.method !== 'GET' && req.method !== 'HEAD';
  if (changes && req.headers['x-atlas'] !== '1') throw refuse();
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
