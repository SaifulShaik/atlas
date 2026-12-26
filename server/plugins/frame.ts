import { createHash } from 'node:crypto';

/**
 * The empty room a plugin runs in: a page without content that starts one worker.
 *
 * The page is sandboxed, so it has an origin of its own that matches nothing. The worker takes over the policy
 * below. It has no document, no storage, no network and no way to Atlas except the port it is given.
 * The plugin's code never runs in this page itself, only in the worker.
 */
const SCRIPT = `addEventListener('message', (event) => {
  if (event.source !== parent) return;
  const url = URL.createObjectURL(new Blob([event.data.runtime], { type: 'text/javascript' }));
  new Worker(url).postMessage(event.data.code, event.ports);
}, { once: true });`;

export const FRAME = `<!doctype html><meta charset="utf-8"><title>Plugin</title><script>${SCRIPT}</script>`;

export const FRAME_POLICY = [
  "default-src 'none'",
  `script-src 'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}' blob:`,
  'worker-src blob:',
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  'sandbox allow-scripts',
].join('; ');
