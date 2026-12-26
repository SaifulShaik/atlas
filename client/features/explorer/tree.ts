import { isSystemFolder } from '../../../shared/areas.ts';
import { fold } from '../../../shared/fuzzy.ts';
import { basename, dirname, inFolder } from '../../../shared/paths.ts';
import type { NoteMeta, NotePath, Settings } from '../../../shared/types.ts';

export type Sort = 'name' | 'edited';

export interface TreeNode {
  /** The path of a folder or note. Areas and "More" start with "/", which no path does. */
  id: string;
  kind: 'area' | 'folder' | 'note' | 'more';
  name: string;
  /** Where it is in the vault. */
  path: string;
  /** Colour step of an area, or null for grey. */
  hue: number | null;
  /** The inbox and other folders the app needs. Their names are changed in the settings. */
  fixed: boolean;
  /** Pictures and other files go here. The tree shows notes only. */
  holdsFiles?: boolean;
  /** Notes inside, at any depth. */
  count: number;
  children: TreeNode[];
}

export const MORE = '/more';
export const areaKey = (id: string): string => `/area/${id}`;

/** The vault itself, for a new folder next to the areas. */
export const TOP: TreeNode = { id: '', kind: 'folder', name: 'the top folder', path: '', hue: null, fixed: true, count: 0, children: [] };

const NONE: TreeNode[] = [];
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const byName = (a: { name: string }, b: { name: string }): number => collator.compare(a.name, b.name);

/** Areas in the order of the settings, then the inbox, daily notes and other folders. Templates and files come last. */
export function buildTree(notes: Map<NotePath, NoteMeta>, folders: string[], { areas, folders: system }: Settings, sort: Sort): TreeNode[] {
  const made = new Map<string, TreeNode>();
  const areaNodes = areas.map(
    (area): TreeNode => ({ id: areaKey(area.id), kind: 'area', name: area.name, path: area.folder, hue: area.hue, fixed: false, count: 0, children: [] }),
  );
  const areaOf = new Map(areaNodes.map((node) => [node.path.toLowerCase(), node]));
  const top = new Map<string, TreeNode>();

  const folder = (path: string): TreeNode => {
    const known = made.get(path);
    if (known) return known;
    const parent = dirname(path);
    const area = parent ? undefined : areaOf.get(path.toLowerCase());
    // The settings may spell the folder in another case than the disk does.
    if (area) area.path = path;
    const node: TreeNode = area ?? { id: path, kind: 'folder', name: basename(path), path, hue: null, fixed: !parent && isSystemFolder(path, system), count: 0, children: [] };
    made.set(path, node);
    if (parent) folder(parent).children.push(node);
    else if (!area) top.set(path.toLowerCase(), node);
    return node;
  };

  for (const path of folders) folder(path);
  const loose: TreeNode[] = [];
  for (const note of notes.values()) {
    const node: TreeNode = { id: note.path, kind: 'note', name: note.title, path: note.path, hue: null, fixed: false, count: 0, children: NONE };
    if (note.folder) folder(note.folder).children.push(node);
    else loose.push(node);
    for (let path = note.folder; path; path = dirname(path)) folder(path).count++;
  }

  const byEdit = (a: TreeNode, b: TreeNode): number => notes.get(b.id)!.modified - notes.get(a.id)!.modified;
  const arrange = (children: TreeNode[], inDaily: boolean): void => {
    // Daily notes are named after their day, so the newest one goes first.
    const compare = sort === 'edited' ? byEdit : inDaily ? (a: TreeNode, b: TreeNode) => byName(b, a) : byName;
    children.sort((a, b) => Number(a.kind === 'note') - Number(b.kind === 'note') || (a.kind === 'note' ? compare(a, b) : byName(a, b)));
  };
  for (const [path, node] of made) arrange(node.children, inFolder(path, system.daily));
  arrange(loose, false);

  const take = (path: string): TreeNode[] => {
    const node = top.get(path.toLowerCase());
    top.delete(path.toLowerCase());
    return node ? [node] : [];
  };
  // New thoughts land in the inbox, so it is shown before its folder exists.
  if (!areaOf.has(system.inbox.toLowerCase())) folder(system.inbox);
  const first = [...take(system.inbox), ...take(system.daily)];
  const files = take(system.files).map((node) => Object.assign(node, { holdsFiles: true }));
  const last = [...take(system.templates), ...files];
  const more: TreeNode[] = last.length ? [{ id: MORE, kind: 'more', name: 'More', path: '', hue: null, fixed: true, count: 0, children: last }] : [];
  return [...areaNodes, ...first, ...[...top.values()].sort(byName), ...loose, ...more];
}

export interface TreeRow {
  key: string;
  /** "empty" and "new" are lines inside `node`: a hint, and the field for a new name. */
  kind: 'node' | 'empty' | 'new';
  node: TreeNode;
  level: number;
  /** Row of the folder around it, or -1. */
  parent: number;
  position: number;
  siblings: number;
  /** Null when there is nothing to open. */
  open: boolean | null;
}

/** The lines on screen, from top to bottom. `naming` is the folder that shows the field for a new name. */
export function visibleRows(tree: TreeNode[], open: ReadonlySet<string>, naming: string | null = null): TreeRow[] {
  const rows: TreeRow[] = [];
  const add = (nodes: TreeNode[], level: number, parent: number): void => {
    nodes.forEach((node, i) => {
      const isOpen = node.kind === 'note' ? null : open.has(node.id);
      const at = rows.push({ key: node.id, kind: 'node', node, level, parent, position: i + 1, siblings: nodes.length, open: isOpen }) - 1;
      if (!isOpen) return;
      const line = { node, level: level + 1, parent: at, position: 1, siblings: 1, open: null };
      if (naming === node.id) rows.push({ ...line, key: `${node.id}//new`, kind: 'new' });
      else if (!node.children.length) rows.push({ ...line, key: `${node.id}//empty`, kind: 'empty' });
      add(node.children, level + 1, at);
    });
  };
  if (naming === TOP.id) rows.push({ key: '//new', kind: 'new', node: TOP, level: 1, parent: -1, position: 1, siblings: 1, open: null });
  add(tree, 1, -1);
  return rows;
}

/** The nodes from the top down to this one, or null when it is not in the tree. */
export function trailTo(tree: TreeNode[], id: string): TreeNode[] | null {
  for (const node of tree) {
    if (node.id === id) return [node];
    const rest = node.children.length ? trailTo(node.children, id) : null;
    if (rest) return [node, ...rest];
  }
  return null;
}

/** Notes and ordinary folders can move. Areas and the app's own folders keep their place. */
export const isMovable = (node: TreeNode): boolean => node.kind === 'note' || (node.kind === 'folder' && !node.fixed);

/** True when moving there would change something and is possible. */
export const canMoveTo = (node: TreeNode, folder: string): boolean =>
  isMovable(node) && dirname(node.path) !== folder && (node.kind === 'note' || !inFolder(folder, node.path));

/** The next row whose name starts with the typed letters, looking down from `from` and around. */
export function rowByLetters(rows: TreeRow[], from: number, typed: string): TreeRow | undefined {
  const wanted = fold(typed);
  // One letter pressed again goes on to the next name; more letters narrow the current one.
  const start = typed.length === 1 ? from + 1 : Math.max(from, 0);
  return [...rows.slice(start), ...rows.slice(0, start)].find((row) => row.kind === 'node' && fold(row.node.name).startsWith(wanted));
}
