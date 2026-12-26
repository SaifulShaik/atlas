import { watch, type FSWatcher } from 'node:fs';
import type { Audience } from './events.ts';
import type { Vault } from './vault.ts';

/**
 * Notices edits made in other apps, such as a text editor, Obsidian or a sync tool.
 * Waits for a short quiet moment, then asks for one rescan.
 *
 * Systems can drop a change, for example while another watcher starts or stops.
 * So it also looks by itself: twice right after the start, and then now and again.
 * While nobody looks at Atlas that is rare, and it looks at once when someone comes back.
 */
export function watchVault(vault: Pick<Vault, 'root'>, rescan: () => Promise<unknown>, audience: Audience): () => void {
  const QUIET = 150;
  const LONGEST = 1500;
  /** Milliseconds between two looks: when someone watches, and when nobody does. */
  let every = { watched: 30_000, alone: 5 * 60_000 };
  let timer: NodeJS.Timeout | undefined;
  let first = 0;
  let closed = false;
  let watcher: FSWatcher | undefined;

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

  let poll: NodeJS.Timeout | undefined;
  const pace = (): void => {
    clearInterval(poll);
    if (!closed) poll = setInterval(soon, audience.watched ? every.watched : every.alone).unref();
  };
  pace();
  const forget = audience.onWatched((watched) => {
    pace();
    if (watched) soon();
  });
  const early = [500, 2000].map((time) => setTimeout(soon, time).unref());

  const fallBack = (): void => {
    // Some network drives cannot report changes, so look more often instead.
    watcher?.close();
    every = { watched: 4000, alone: 60_000 };
    pace();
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
    forget();
    clearTimeout(timer);
    clearInterval(poll);
    early.forEach(clearTimeout);
    watcher?.close();
  };
}
