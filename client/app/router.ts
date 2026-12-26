import { create } from 'zustand';
import type { AreaId, NotePath } from '../../shared/types.ts';
import { encodePath } from '../lib/api.ts';

export type Route =
  | { view: 'brain'; note?: NotePath }
  | { view: 'company'; area?: AreaId }
  /** `part` opens the weekly review, or the loose ends. */
  | { view: 'today'; part?: 'review' }
  | { view: 'tidy'; part?: 'loose-ends' }
  | { view: 'skills'; id?: string }
  | { view: 'review'; id?: string }
  | { view: 'search'; query?: string }
  | { view: 'settings'; section?: string }
  | { view: 'plugin'; id: string }
  | { view: 'note'; path: NotePath; line?: number };

export type ViewId = Route['view'];

/** Every place in the app has its own address, so back, forward and reload all work. */
export function toHref(route: Route): string {
  switch (route.view) {
    case 'brain':
      return route.note ? `/?note=${encodeURIComponent(route.note)}` : '/';
    case 'company':
      return route.area ? `/company/${encodeURIComponent(route.area)}` : '/company';
    case 'skills':
    case 'review':
      return route.id ? `/${route.view}/${encodeURIComponent(route.id)}` : `/${route.view}`;
    case 'search':
      return route.query ? `/search?q=${encodeURIComponent(route.query)}` : '/search';
    case 'settings':
      return route.section ? `/settings/${route.section}` : '/settings';
    case 'plugin':
      return `/plugin/${encodeURIComponent(route.id)}`;
    case 'note':
      return `/note/${encodePath(route.path)}${route.line ? `#L${route.line}` : ''}`;
    default:
      return route.part ? `/${route.view}/${route.part}` : `/${route.view}`;
  }
}

export function fromHref(href: string): Route {
  const url = new URL(href, 'http://localhost');
  const [view = '', ...rest] = url.pathname.slice(1).split('/');
  let tail = '';
  try {
    tail = decodeURIComponent(rest.join('/'));
  } catch {
    // A broken address opens the view without its detail.
  }
  switch (view) {
    case 'company':
      return { view, area: tail || undefined };
    case 'skills':
    case 'review':
      return { view, id: tail || undefined };
    case 'today':
      return { view, part: tail === 'review' ? tail : undefined };
    case 'tidy':
      return { view, part: tail === 'loose-ends' ? tail : undefined };
    case 'search':
      return { view, query: url.searchParams.get('q') ?? undefined };
    case 'settings':
      return { view, section: tail || undefined };
    case 'plugin':
      return tail ? { view, id: tail } : { view: 'brain' };
    case 'note': {
      if (!tail) return { view: 'brain' };
      const line = /^#L(\d+)$/.exec(url.hash)?.[1];
      return { view, path: tail, line: line ? Number(line) : undefined };
    }
    default:
      return { view: 'brain', note: url.searchParams.get('note') ?? undefined };
  }
}

export const useRoute = create<{ route: Route }>()(() => ({ route: fromHref(location.href) }));

export function go(route: Route, { replace = false } = {}): void {
  const href = toHref(route);
  const same = href === location.pathname + location.search + location.hash;
  if (replace) history.replaceState(null, '', href);
  else if (!same) history.pushState(null, '', href);
  useRoute.setState({ route });
}

export const currentRoute = (): Route => useRoute.getState().route;

addEventListener('popstate', () => useRoute.setState({ route: fromHref(location.href) }));
