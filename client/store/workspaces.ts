import { create } from 'zustand';
import type { WorkspaceInfo, WorkspaceKind } from '../../shared/types.ts';
import { api, ApiFailure, messageOf, onOtherWorkspace } from '../lib/api.ts';
import { holdsWords } from '../lib/letGo.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { unsaved } from './actions.ts';
import { confirm, toast } from './ui.ts';
import { useVault } from './vault.ts';

/** The workspaces of this computer. Empty for a folder that stands alone, such as the sample company. */
export const useWorkspaces = create<{ list: WorkspaceInfo[]; adding: boolean }>()(() => ({ list: [], adding: false }));

export const KIND: Record<WorkspaceKind, string> = { business: 'Business', personal: 'Personal' };

/** What the view of defects is called. At home nothing is a defect. */
export const DEFECTS_VIEW: Record<WorkspaceKind, string> = { business: 'Defects', personal: 'Things to fix' };

/** "2 defects", or "2 things to fix" at home. */
export const defectCount = (count: number, kind: WorkspaceKind): string => (kind === 'personal' ? `${count} ${count === 1 ? 'thing' : 'things'} to fix` : `${count} ${count === 1 ? 'defect' : 'defects'}`);

/** The view with all areas around the brain. Nobody calls a private life a company. */
export const AREAS_VIEW: Record<WorkspaceKind, string> = { business: 'Company', personal: 'Areas' };

export const useKind = (): WorkspaceKind => useVault((state) => state.info.kind);

export const openAddWorkspace = (): void => useWorkspaces.setState({ adding: true });

/** A folder on a drive can come and go, so the list is read again each time somebody wants to see it. */
export async function loadWorkspaces(): Promise<void> {
  const list = await api.workspaces().catch(() => null);
  if (list) useWorkspaces.setState({ list });
}

const SWITCHED = 'atlas:switched';
let leaving = false;

/** Loads the page again for the workspace that is open now. Unsaved text of notes is kept in this browser. */
export function startAgain(): void {
  leaving = true;
  try {
    sessionStorage.setItem(SWITCHED, '1');
  } catch {
    // Then the new page just does not say it.
  }
  location.replace('/');
}

/** Says where you are after a switch. */
export function greet(): void {
  try {
    if (!sessionStorage.getItem(SWITCHED)) return;
    sessionStorage.removeItem(SWITCHED);
  } catch {
    return;
  }
  const { name, kind } = useVault.getState().info;
  toast(`${name} is open now. It is ${kind === 'personal' ? 'personal' : 'for business'}.`);
}

export const OVER = `${ON_PHONE ? 'Another workspace is open on your computer, or this phone was removed there' : 'Another workspace is open now'}, so nothing here can be saved any more. Copy the words you still need, then load the page again.`;

/** Another window opened another workspace. This page has nothing to show any more. */
export function pageIsOver(): void {
  if (leaving || useVault.getState().over) return;
  if (!holdsWords()) {
    startAgain();
    return;
  }
  useVault.setState({ over: true });
  toast(OVER, { kind: 'error', action: { label: 'Load again', run: startAgain } });
}
onOtherWorkspace.add(pageIsOver);
/** After a switch some browsers bring back an old page as it was. */
addEventListener('pageshow', (event) => {
  if (event.persisted) location.replace('/');
});

let switching = false;

/** Saves what is open, asks where something would be lost, and opens another workspace. Without `ask`, words in fields do not count. */
export async function switchTo(id: string, { ask = true } = {}): Promise<void> {
  if (switching || id === useVault.getState().info.workspace) return;
  switching = true;
  try {
    const saved = await Promise.all(Array.from(unsaved.values(), (save) => save())).then(() => true, () => false);
    if (!saved && !(await confirm({ title: 'A note could not be saved', body: 'Its text stays in this browser and comes back when you open the note in this workspace again.', confirm: 'Switch anyway', cancel: 'Stay' }))) return;
    if (ask && holdsWords() && !(await confirm({ title: 'You have typed something that is not saved', body: 'It is lost when you switch now.', confirm: 'Switch anyway', cancel: 'Stay' }))) return;
    await enter(id, false);
  } catch (error) {
    if (!leaving) toast(messageOf(error), { kind: 'error' });
    void loadWorkspaces();
  } finally {
    switching = false;
  }
}

async function enter(id: string, stop: boolean): Promise<void> {
  try {
    // The news that this page is over can come before the answer.
    await api.openWorkspace(id, stop);
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'running') throw error;
    const { count } = error.details as { count: number };
    const one = count === 1;
    if (
      await confirm({
        title: one ? 'A skill is still working' : `${count} skills are still working`,
        body: `Atlas reads only one workspace at a time. ${one ? 'Stop it, or stay until its draft is there.' : 'Stop them, or stay until their drafts are there.'}`,
        confirm: one ? 'Stop it and switch' : 'Stop them and switch',
        cancel: 'Stay',
      })
    )
      await enter(id, true);
    return;
  }
  startAgain();
}
