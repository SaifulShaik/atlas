import { areaNameProblem } from '../../../shared/areas.ts';
import { basename, dirname, inFolder, join, stripMd, titleOf, titleProblem } from '../../../shared/paths.ts';
import type { Area, NotePath } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { attempt, moveNote, renameNote } from '../../store/actions.ts';
import { changeAreas } from '../../store/areas.ts';
import { toast } from '../../store/ui.ts';
import { graphOf, useVault } from '../../store/vault.ts';
import { areaKey, type TreeNode } from './tree.ts';

/** Why a name cannot be used here, or null. `self` is the node that gets a new name. */
export function nameProblem(kind: 'note' | 'folder' | 'area', name: string, folder: string, self?: TreeNode): string | null {
  const wanted = name.trim();
  if (!wanted) return `Give the ${kind} a name.`;
  const { notes, folders, settings } = useVault.getState();
  const otherAreas = settings.areas.filter((area) => areaKey(area.id) !== self?.id).map((area) => area.name);
  const problem = kind === 'area' ? areaNameProblem(wanted, otherAreas, settings.folders) : titleProblem(wanted);
  if (problem) return problem;
  const path = join(folder, kind === 'note' ? `${wanted}.md` : wanted).toLowerCase();
  const others = kind === 'note' ? [...notes.keys()] : [...folders, ...settings.areas.map((area) => area.folder)];
  const taken = others.some((other) => other.toLowerCase() === path && other !== self?.path);
  return taken ? `There is already a ${kind === 'note' ? 'note' : 'folder'} called "${wanted}" here.` : null;
}

export async function createFolder(path: string): Promise<boolean> {
  const done = await attempt(async () => {
    await api.createFolder(path);
    useVault.setState(({ folders }) => ({ folders: folders.includes(path) ? folders : [...folders, path] }));
    return true;
  });
  return done ?? false;
}

/** Only an empty folder can go, so no note ever disappears with it. */
export async function trashFolder(node: TreeNode): Promise<boolean> {
  if (node.count || node.children.length) {
    const inside = node.count === 1 ? 'a note' : node.count ? `${node.count} notes` : 'other folders';
    toast(`"${node.name}" still holds ${inside}. Move them first, then the folder can go.`, { kind: 'error' });
    return false;
  }
  const done = await attempt(async () => {
    await api.removeFolder(node.path);
    useVault.setState(({ folders }) => ({ folders: folders.filter((folder) => folder !== node.path) }));
    toast(`Removed the folder "${node.name}".`, { action: { label: 'Undo', run: () => createFolder(node.path) } });
    return true;
  });
  return done ?? false;
}

/** Gives a note, folder or area a new name. Returns its new path, or null when that failed. */
export async function renameNode(node: TreeNode, name: string): Promise<string | null> {
  if (node.kind === 'note') return (await renameNote(node.path, name)) ? join(dirname(node.path), `${name}.md`) : null;
  if (node.kind === 'folder') {
    const to = join(dirname(node.path), name);
    return (await moveNote(node.path, to)) ? to : null;
  }
  // The folder keeps the name of its area, unless someone chose another one on purpose.
  const inStep = node.path.toLowerCase() === node.name.toLowerCase();
  const change = (area: Area): Area => (areaKey(area.id) === node.id ? { ...area, name, folder: inStep ? name : area.folder } : area);
  const done = await changeAreas((areas) => areas.map(change), `Renamed the area to "${name}".`, inStep ? { from: node.path, to: name } : undefined);
  return done ? (inStep ? name : node.path) : null;
}

/** Follows a folder to its new place: "Sales/Deals/Old" becomes "People/Deals/Old". */
export const followFolder = (path: string, from: string, to: string): string => (inFolder(path, from) ? to + path.slice(from.length) : path);

/** The shortest [[link]] that leads to this note. */
export function linkTo(path: NotePath): string {
  const { resolve } = graphOf(useVault.getState().notes);
  return `[[${resolve(titleOf(path)) === path ? titleOf(path) : stripMd(path)}]]`;
}

export async function copyLink(path: NotePath): Promise<void> {
  const link = linkTo(path);
  await navigator.clipboard.writeText(link).then(
    () => toast(`Copied ${link}. Paste it into any note.`),
    () => toast('The browser did not allow copying.', { kind: 'error' }),
  );
}

export const moveInto = (path: string, folder: string): string => join(folder, basename(path));
