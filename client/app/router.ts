import { create } from 'zustand';
import type { AreaId, AskKind, NotePath } from '../../shared/types.ts';
import { isDay } from '../../shared/dates.ts';
import { encodePath } from '../lib/api.ts';
import { WORKSPACE } from '../lib/workspace.ts';

export type Route =
  | { view: 'brain'; note?: NotePath }
  | { view: 'company'; area?: AreaId }
  /** `part` opens the weekly review, or the loose ends. */
  | { view: 'today'; part?: 'review' }
  /** `at` is the day to show, or the note of the routine. Without `mode` it opens as it was last time. */
  | { view: 'calendar'; mode?: CalendarMode; at?: string }
  | { view: 'tidy'; part?: 'loose-ends' }
  | { view: 'subscriptions' }
  | { view: 'money' }
  | { view: 'fitness' }
  /** The whole day at a glance. */
  | { view: 'start' }
  | { view: 'defects' }
  /** `job` and `area` fill in the form. */
  | { view: 'ask'; job?: AskKind; area?: AreaId }
  | { view: 'skills'; id?: string }
  | { view: 'review'; id?: string }
  | { view: 'search'; query?: string }
  | { view: 'settings'; section?: string }
  | { view: 'plugin'; id: string }
  | { view: 'note'; path: NotePath; line?: number };

export type CalendarMode = 'day' | 'week' | 'month' | 'routine';
const MODES: CalendarMode[] = ['day', 'week', 'month', 'routine'];

export type ViewId = Route['view'];

const JOBS: AskKind[] = ['question', 'week', 'month', 'fill'];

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
    case 'ask':
      return `/ask${route.job ? `/${route.job}${route.area ? `/${encodeURIComponent(route.area)}` : ''}` : ''}`;
    case 'calendar':
      return `/calendar${route.mode ? `/${route.mode}${route.at ? `/${encodePath(route.at)}` : ''}` : ''}`;
    case 'subscriptions':
    case 'money':
    case 'fitness':
    case 'start':
    case 'defects':
      return `/${route.view}`;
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
    case 'ask': {
      const [name, ...area] = tail.split('/');
      const job = JOBS.find((one) => one === name);
      return { view, job, area: (job && area.join('/')) || undefined };
    }
    case 'today':
      return { view, part: tail === 'review' ? tail : undefined };
    case 'tidy':
      return { view, part: tail === 'loose-ends' ? tail : undefined };
    case 'search':
      return { view, query: url.searchParams.get('q') ?? undefined };
    case 'settings':
      return { view, section: tail || undefined };
    case 'calendar': {
      const [name, ...at] = tail.split('/');
      const mode = MODES.find((one) => one === name);
      const where = at.join('/');
      return { view, mode, at: mode && (mode === 'routine' ? where : isDay(where) && where) || undefined };
    }
    case 'subscriptions':
    case 'money':
    case 'fitness':
    case 'start':
    case 'defects':
      return { view };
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

/** Each step in the history says which workspace it was in. */
const HERE = { workspace: WORKSPACE };

/** Going back past a switch would look for a note of the other workspace. The brain of this one opens instead. */
function readPlace(): Route {
  const from = (history.state as Partial<typeof HERE> | null)?.workspace;
  history.replaceState(HERE, '', from === undefined || from === WORKSPACE ? location.href : '/');
  return fromHref(location.href);
}

export const useRoute = create<{ route: Route }>()(() => ({ route: readPlace() }));

export function go(route: Route, { replace = false } = {}): void {
  const href = toHref(route);
  const same = href === location.pathname + location.search + location.hash;
  if (replace) history.replaceState(HERE, '', href);
  else if (!same) history.pushState(HERE, '', href);
  useRoute.setState({ route });
}

export const currentRoute = (): Route => useRoute.getState().route;

addEventListener('popstate', () => useRoute.setState({ route: readPlace() }));

/** The brain with nothing chosen. A conversation that is held here gets the whole window. */
export const useIsHome = (): boolean => useRoute(({ route }) => route.view === 'brain' && !route.note);
