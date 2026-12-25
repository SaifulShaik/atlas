import { create } from 'zustand';
import type { NotePath } from '../../shared/types.ts';
import { currentRoute, go } from '../app/router.ts';
import { load, store } from '../lib/storage.ts';

/**
 * Open notes, in order. The route says which one is showing.
 * As in Obsidian, a note opens in the current tab; hold Cmd or Ctrl for a new one.
 */
export const useTabs = create<{ tabs: NotePath[]; last: NotePath | null }>()(() => ({ tabs: load<NotePath[]>('tabs', []), last: load<NotePath | null>('last-tab', null) }));

useTabs.subscribe(({ tabs, last }) => {
  store('tabs', tabs);
  store('last-tab', last);
});

export function openNote(path: NotePath, { newTab = false, line, replace = false }: { newTab?: boolean; line?: number; replace?: boolean } = {}): void {
  const { tabs, last } = useTabs.getState();
  const route = currentRoute();
  const current = route.view === 'note' ? route.path : last;
  let next = tabs;
  if (!tabs.includes(path)) {
    const at = current === null ? -1 : tabs.indexOf(current);
    if (at < 0) next = [...tabs, path];
    else if (newTab) next = tabs.toSpliced(at + 1, 0, path);
    else next = tabs.with(at, path);
  }
  useTabs.setState({ tabs: next, last: path });
  go({ view: 'note', path, line }, { replace });
}

export function closeTab(path: NotePath): void {
  const { tabs, last } = useTabs.getState();
  const at = tabs.indexOf(path);
  if (at < 0) return;
  const next = tabs.toSpliced(at, 1);
  const neighbour = next[Math.min(at, next.length - 1)] ?? null;
  useTabs.setState({ tabs: next, last: last === path ? neighbour : last });
  const route = currentRoute();
  if (route.view === 'note' && route.path === path) go(neighbour ? { view: 'note', path: neighbour } : { view: 'brain' });
}

/** Keeps tabs and the address right after notes move or disappear. */
export function followTabs(moved: Record<NotePath, NotePath>, removed: NotePath[] = []): void {
  const { tabs, last } = useTabs.getState();
  const next = [...new Set(tabs.map((path) => moved[path] ?? path))].filter((path) => !removed.includes(path) || Object.values(moved).includes(path));
  const newLast = last && (moved[last] ?? last);
  useTabs.setState({ tabs: next, last: newLast && next.includes(newLast) ? newLast : (next.at(-1) ?? null) });
  const route = currentRoute();
  if (route.view === 'note' && moved[route.path]) go({ view: 'note', path: moved[route.path]!, line: route.line }, { replace: true });
}
