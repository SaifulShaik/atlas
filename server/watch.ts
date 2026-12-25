import { watch, type FSWatcher } from 'node:fs';
import type { Vault } from './vault.ts';

/**
 * Notices edits made in other apps, such as a text editor, Obsidian or a sync tool.
 * Waits for a short quiet moment, then asks for one rescan.
 */
export function watchVault(vault: Vault, rescan: () => Promise<unknown>): () => void {
  const QUIET = 150;
  const LONGEST = 1500;
  let timer: NodeJS.Timeout | undefined;
  let first = 0;
  let closed = false;
  let watcher: FSWatcher | undefined;
  let poll: NodeJS.Timeout | undefined;

  const soon = (): void => {
    if (closed) return;
    const now = Date.now();
    first ||= now;
    clearTimeout(timer);
    timer = setTimeout(() => {
      first = 0;
      rescan().catch(() => {});
    }, Math.max(0, Math.min(QUIET, first + LONGEST - now)));
  };

  const hidden = (name: string | null): boolean => name !== null && name.split(/[/\\]/).some((part) => part.startsWith('.'));

  const fallBack = (): void => {
    // Some network drives cannot report changes, so look every few seconds instead.
    watcher?.close();
    if (!closed) poll ??= setInterval(soon, 4000).unref();
  };

  try {
    watcher = watch(vault.root, { recursive: true }, (_, name) => {
      if (!hidden(name)) soon();
    });
    watcher.on('error', fallBack);
  } catch {
    fallBack();
  }

  return () => {
    closed = true;
    clearTimeout(timer);
    clearInterval(poll);
    watcher?.close();
  };
}
