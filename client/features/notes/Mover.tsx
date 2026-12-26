import { useMemo } from 'react';
import { create } from 'zustand';
import type { NotePath } from '../../../shared/types.ts';
import { basename, join, titleOf } from '../../../shared/paths.ts';
import { moveNote } from '../../store/actions.ts';
import { MoveDialog } from '../explorer/MoveDialog.tsx';
import type { TreeNode } from '../explorer/tree.ts';

const useMover = create<{ path: NotePath | null }>()(() => ({ path: null }));

/** Lets someone pick another folder for a note. */
export const askMove = (path: NotePath): void => useMover.setState({ path });

const close = (): void => useMover.setState({ path: null });

export function Mover() {
  const path = useMover((state) => state.path);
  const node = useMemo((): TreeNode | null => path === null ? null : { id: path, kind: 'note', name: titleOf(path), path, hue: null, fixed: false, count: 1, children: [] }, [path]);
  if (!node) return null;
  return (
    <MoveDialog
      node={node}
      onClose={close}
      onMove={(folder) => {
        close();
        void moveNote(node.path, join(folder, basename(node.path)));
      }}
    />
  );
}
