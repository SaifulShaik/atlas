import { ArrowLeftRight, ListX, Plus } from 'lucide-react';
import type { WorkspaceInfo, WorkspaceKind } from '../../../shared/types.ts';
import { api, messageOf } from '../../lib/api.ts';
import { attempt } from '../../store/actions.ts';
import { confirm, toast } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { KIND, openAddWorkspace, switchTo, useWorkspaces } from '../../store/workspaces.ts';
import { Button, Segments } from '../../ui/index.ts';
import { SavedField } from './SavedField.tsx';
import css from './settings.module.css';

const KINDS = Object.entries(KIND).map(([value, label]) => ({ value: value as WorkspaceKind, label }));

async function takeOff({ id, name, path }: WorkspaceInfo): Promise<void> {
  const sure = await confirm({ title: `Take "${name}" off the list?`, body: `Its folder ${path} stays as it is, with every note in it. To see it here again, add the same folder.`, confirm: 'Take off the list' });
  if (sure && (await attempt(() => api.removeWorkspace(id)))) toast(`"${name}" is off the list. Its files are still in ${path}.`);
}

function WorkspaceRow({ workspace }: { workspace: WorkspaceInfo }) {
  const { id, name, kind, path, missing } = workspace;
  const open = useVault((state) => state.info.workspace) === id;
  const change = async (to: { name?: string; kind?: WorkspaceKind }): Promise<string | null> => api.editWorkspace(id, to).then(() => null, messageOf);
  return (
    <li className={css.workspace}>
      <div className={css.line}>
        <SavedField label={`Name of the workspace ${name}`} hideLabel value={name} maxLength={60} check={(text) => (text ? null : 'Give the workspace a name.')} save={(text) => change({ name: text })} />
        <Segments label={`Kind of ${name}`} value={kind} options={KINDS} onChange={(value) => void attempt(() => api.editWorkspace(id, { kind: value }))} />
      </div>
      <div className={css.line}>
        <code>{path}</code>
        {missing && <span>The folder is not there right now.</span>}
        {open ? (
          <span>Open now</span>
        ) : (
          <>
            <Button size="small" icon={ArrowLeftRight} aria-label={`Open ${name}`} onClick={() => void switchTo(id)}>
              Open
            </Button>
            <Button size="small" variant="quiet" icon={ListX} aria-label={`Take ${name} off the list`} onClick={() => void takeOff(workspace)}>
              Take off the list
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** All workspaces of this computer. Files are never deleted from here. */
export function WorkspaceList() {
  const list = useWorkspaces((state) => state.list);
  if (!list.length) return null;
  return (
    <div className={css.item}>
      <h3>All workspaces</h3>
      <p className={css.hint}>Each one has its own folder, settings and drafts. Only one is open at a time. Search and skills never look into the others.</p>
      <ul className={css.workspaces}>
        {list.map((workspace) => (
          <WorkspaceRow key={workspace.id} workspace={workspace} />
        ))}
      </ul>
      <Button icon={Plus} onClick={openAddWorkspace}>
        Add a workspace
      </Button>
    </div>
  );
}
