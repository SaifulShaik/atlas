import type { LinkRef, NoteMeta, NotePath } from './types.ts';
import { basename, dirname, stripMd, titleOf } from './paths.ts';
import { findLinks, maskCode } from './parse.ts';

export interface Backlink {
  from: NotePath;
  line: number;
}

export interface BrokenLink extends Backlink {
  target: string;
}

export interface Graph {
  /** Notes each note links to, without repeats. */
  out: Map<NotePath, NotePath[]>;
  back: Map<NotePath, Backlink[]>;
  broken: BrokenLink[];
  resolve: Resolver;
  /** Number of different notes connected to this one, in either direction. */
  degree: (path: NotePath) => number;
}

export type Resolver = (target: string, from?: NotePath) => NotePath | null;

/** [[plan.pdf]] and ![[logo.png]] point at files, not at notes. */
export const isFileTarget = (target: string): boolean =>
  /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|pdf|mp[34]|m4a|mov|webm|wav|ogg|csv|xlsx?|docx?|pptx?|zip|txt|json|canvas)$/i.test(target);

function normalise(base: string, relative: string): string {
  const parts = relative.startsWith('/') || !base ? [] : base.split('/');
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export function makeResolver(notes: Iterable<Pick<NoteMeta, 'path' | 'aliases'>>): Resolver {
  const byPath = new Map<string, NotePath>();
  const byName = new Map<string, NotePath[]>();
  const byAlias = new Map<string, NotePath[]>();
  const add = (map: Map<string, NotePath[]>, key: string, path: NotePath): void => {
    const list = map.get(key);
    if (list) list.push(path);
    else map.set(key, [path]);
  };
  for (const { path, aliases } of notes) {
    const key = stripMd(path).toLowerCase();
    byPath.set(key, path);
    add(byName, basename(key), path);
    for (const alias of aliases) add(byAlias, alias.toLowerCase(), path);
  }
  const nearest = (paths: NotePath[] | undefined, from?: NotePath): NotePath | null => {
    if (!paths?.length) return null;
    if (paths.length === 1) return paths[0]!;
    const home = from === undefined ? null : dirname(from);
    return [...paths].sort(
      (a, b) =>
        Number(dirname(b) === home) - Number(dirname(a) === home) ||
        a.split('/').length - b.split('/').length ||
        a.localeCompare(b),
    )[0]!;
  };
  return (target, from) => {
    const key = stripMd(target.trim()).toLowerCase();
    if (!key) return null;
    if (key.includes('/')) {
      const base = from === undefined ? '' : dirname(from).toLowerCase();
      const direct = byPath.get(normalise('', key)) ?? byPath.get(normalise(base, key));
      if (direct) return direct;
      const tail = normalise('', key);
      return nearest(byName.get(basename(tail))?.filter((path) => stripMd(path).toLowerCase().endsWith(`/${tail}`)), from);
    }
    return nearest(byName.get(key), from) ?? nearest(byAlias.get(key), from);
  };
}

export function buildGraph(notes: NoteMeta[]): Graph {
  const resolve = makeResolver(notes);
  const out = new Map<NotePath, NotePath[]>();
  const back = new Map<NotePath, Backlink[]>();
  const broken: BrokenLink[] = [];
  for (const note of notes) {
    const targets = new Set<NotePath>();
    for (const link of note.links) {
      if (!link.target || isFileTarget(link.target)) continue;
      const path = resolve(link.target, note.path);
      if (!path) {
        broken.push({ from: note.path, target: link.target, line: link.line });
        continue;
      }
      if (path === note.path) continue;
      targets.add(path);
      const list = back.get(path);
      if (list) list.push({ from: note.path, line: link.line });
      else back.set(path, [{ from: note.path, line: link.line }]);
    }
    out.set(note.path, [...targets]);
  }
  const degrees = new Map<NotePath, number>();
  for (const note of notes) {
    const near = new Set(out.get(note.path));
    for (const link of back.get(note.path) ?? []) near.add(link.from);
    degrees.set(note.path, near.size);
  }
  return { out, back, broken, resolve, degree: (path) => degrees.get(path) ?? 0 };
}

/** Rewrites link targets. Return null from `change` to leave a link alone. */
export function rewriteLinks(source: string, change: (link: LinkRef) => string | null): string {
  let result = '';
  let last = 0;
  for (const { start, end, ...link } of findLinks(maskCode(source))) {
    const next = change(link);
    if (next === null || next === source.slice(start, end)) continue;
    result += source.slice(last, start) + next;
    last = end;
  }
  return result + source.slice(last);
}

/** Path from one folder to a note, for [text](../Other/Note.md). */
export function relativePath(fromFolder: string, to: NotePath): string {
  const from = fromFolder ? fromFolder.split('/') : [];
  const target = to.split('/');
  let same = 0;
  while (same < from.length && same < target.length - 1 && from[same] === target[same]) same++;
  return [...from.slice(same).map(() => '..'), ...target.slice(same)].join('/');
}

const encodePath = (path: string): string => path.split('/').map((part) => encodeURIComponent(part)).join('/');

/**
 * Keeps links working after notes move or get a new name.
 * `moved` maps old paths to new ones; `before` resolves links as they were, `after` as they are now.
 */
export function followMoves(
  source: string,
  from: { before: NotePath; after: NotePath },
  moved: Map<NotePath, NotePath>,
  before: Resolver,
  after: Resolver,
): string {
  const selfMoved = dirname(from.before) !== dirname(from.after);
  return rewriteLinks(source, (link) => {
    if (!link.target || isFileTarget(link.target)) return null;
    const old = before(link.target, from.before);
    if (!old) return null;
    const now = moved.get(old) ?? old;
    if (link.kind === 'md') {
      if (now === old && !selfMoved) return null;
      return encodePath(relativePath(dirname(from.after), now));
    }
    if (after(link.target, from.after) === now && !moved.has(old)) return null;
    // Keep the short form when it still points at the right note.
    if (!link.target.includes('/')) {
      const title = titleOf(now);
      if (after(title, from.after) === now) return after(link.target, from.after) === now ? null : title;
    }
    return stripMd(now);
  });
}
