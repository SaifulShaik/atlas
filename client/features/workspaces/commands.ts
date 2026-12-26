import { ArrowLeftRight, Network, Plus, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { useCommandsHere, type Command } from '../../app/commands.ts';
import { go } from '../../app/router.ts';
import { AREAS_VIEW, DEFECTS_VIEW, KIND, openAddWorkspace, switchTo, useKind, useWorkspaces } from '../../store/workspaces.ts';
import { useVault } from '../../store/vault.ts';

/** Commands to change workspaces, for the palette. */
export function useWorkspaceCommands(): void {
  const list = useWorkspaces((state) => state.list);
  const here = useVault((state) => state.info.workspace);
  const kind = useKind();
  const commands = useMemo<Command[]>(() => {
    if (!list.length) return [];
    return [
      ...list
        .filter(({ id }) => id !== here)
        .map(({ id, name, kind: what }): Command => ({ id: `workspace-${id}`, title: `Switch to ${name}`, group: 'Go to', icon: ArrowLeftRight, words: `workspace open ${KIND[what]}`, run: () => switchTo(id) })),
      { id: 'workspace-add', title: 'Add a workspace', group: 'Do', icon: Plus, words: 'new personal business private folder', run: openAddWorkspace },
    ];
  }, [list, here]);
  useCommandsHere(commands);
  const named = useMemo<Command[]>(
    () => (kind === 'personal' ? [{ id: 'go-company', title: AREAS_VIEW.personal, group: 'Go to', icon: Network, keys: 'alt+2', words: 'overview dashboard', run: () => go({ view: 'company' }) }, { id: 'go-defects', title: DEFECTS_VIEW.personal, group: 'Go to', icon: TriangleAlert, keys: 'alt+7', words: 'issues problems broken wrong defects', run: () => go({ view: 'defects' }) }] : []),
    [kind],
  );
  useCommandsHere(named);
}
