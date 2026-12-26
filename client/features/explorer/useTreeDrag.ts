import { useRef, useState, type DragEvent, type RefObject } from 'react';
import { linkTo } from './actions.ts';
import css from './explorer.module.css';
import { canMoveTo, isMovable, type TreeNode, type TreeRow } from './tree.ts';

const OPEN_AFTER = 600;
/** Close to the edge the list scrolls by itself. */
const EDGE = 36;

interface Drag {
  node: TreeNode;
  /** Folders that opened because the pointer rested on them. */
  opened: string[];
  /** Closed folder under the pointer. */
  over: string | null;
  timer: number;
  y: number;
  frame: number;
}

interface TreeDragOptions {
  rows: TreeRow[];
  scroller: RefObject<HTMLDivElement | null>;
  rowAt: (target: EventTarget) => TreeRow | undefined;
  setFolders: (ids: string[], open: boolean) => void;
  onMove: (node: TreeNode, folder: TreeNode) => void;
}

/** Drag a note or folder onto a folder, or onto anything inside it. Escape cancels, as the browser does it. */
export function useTreeDrag({ rows, scroller, rowAt, setFolders, onMove }: TreeDragOptions) {
  const drag = useRef<Drag | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);

  const rest = (): void => {
    if (!drag.current) return;
    clearTimeout(drag.current.timer);
    cancelAnimationFrame(drag.current.frame);
    Object.assign(drag.current, { over: null, frame: 0 });
  };

  /** Folders that opened on the way close again, except the ones around the new place. */
  const finish = (into?: TreeNode): void => {
    if (!drag.current) return;
    rest();
    const around = new Set<string>();
    for (let row = rows.find(({ node }) => node === into); row; row = rows[row.parent]) around.add(row.node.id);
    setFolders(drag.current.opened.filter((id) => !around.has(id)), false);
    drag.current = null;
    setDragged(null);
    setTarget(null);
  };

  const scroll = (): void => {
    const state = drag.current;
    const box = scroller.current;
    if (!state || !box) return;
    const { top, bottom } = box.getBoundingClientRect();
    const pull = Math.max(0, top + EDGE - state.y) - Math.max(0, state.y - bottom + EDGE);
    if (pull) box.scrollTop -= pull / 4;
    state.frame = pull ? requestAnimationFrame(scroll) : 0;
  };

  const handlers = {
    onDragStart: (event: DragEvent) => {
      const row = rowAt(event.target);
      if (!row || row.kind !== 'node' || !isMovable(row.node)) {
        event.preventDefault();
        return;
      }
      const { node } = row;
      drag.current = { node, opened: [], over: null, timer: 0, y: event.clientY, frame: 0 };
      setDragged(node.id);
      // Dropped into a text, a note becomes a link.
      event.dataTransfer.setData('text/plain', node.kind === 'note' ? linkTo(node.path) : node.name);
      event.dataTransfer.effectAllowed = 'copyMove';
      const ghost = document.createElement('div');
      ghost.className = css.ghost!;
      ghost.textContent = node.name;
      document.body.append(ghost);
      event.dataTransfer.setDragImage(ghost, -10, 10);
      setTimeout(() => ghost.remove());
    },
    onDragOver: (event: DragEvent) => {
      const state = drag.current;
      if (!state) return;
      const row = rowAt(event.target);
      const folder = !row ? undefined : row.kind === 'node' && row.node.kind === 'note' ? rows[row.parent]?.node : row.node;
      const fits = folder && folder.kind !== 'more' && canMoveTo(state.node, folder.path);
      setTarget(fits ? folder.id : null);
      if (fits) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }
      const closed = row?.open === false ? row.node.id : null;
      if (closed !== state.over) {
        clearTimeout(state.timer);
        state.over = closed;
        if (closed) {
          state.timer = window.setTimeout(() => {
            state.opened.push(closed);
            setFolders([closed], true);
          }, OPEN_AFTER);
        }
      }
      state.y = event.clientY;
      if (!state.frame) scroll();
    },
    onDragLeave: (event: DragEvent) => {
      if (scroller.current?.contains(event.relatedTarget as Node | null)) return;
      rest();
      setTarget(null);
    },
    onDrop: (event: DragEvent) => {
      const state = drag.current;
      const folder = rows.find(({ node }) => node.id === target)?.node;
      if (!state || !folder) return;
      event.preventDefault();
      const { node } = state;
      finish(folder);
      onMove(node, folder);
    },
    onDragEnd: () => finish(),
  };
  return { dragged, target, handlers };
}
