import { Brain, Copy, Ellipsis, FilePlus2, FolderInput, FolderPlus, ListCollapse, Network, PencilLine, Settings2, Shapes, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { makeArea, MAX_AREAS } from '../../../shared/areas.ts';
import { dirname, join } from '../../../shared/paths.ts';
import { go, useRoute } from '../../app/router.ts';
import { APPLE } from '../../lib/keys.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { load, store } from '../../lib/storage.ts';
import { createNote, moveNote, showInBrain, trashNote } from '../../store/actions.ts';
import { changeAreas } from '../../store/areas.ts';
import { markOpened } from '../../store/recent.ts';
import { openNote } from '../../store/tabs.ts';
import { useUi } from '../../store/ui.ts';
import { isTemplate, useNotes, useSettings, useVault } from '../../store/vault.ts';
import { IconButton, Menu, MenuList, type MenuEntry } from '../../ui/index.ts';
import { copyLink, createFolder, followFolder, moveInto, nameProblem, renameNode, trashFolder } from './actions.ts';
import css from './explorer.module.css';
import { MoveDialog } from './MoveDialog.tsx';
import { NameRow, Row } from './Row.tsx';
import { areaKey, buildTree, isMovable, rowByLetters, TOP, trailTo, visibleRows, type Sort, type TreeNode, type TreeRow } from './tree.ts';
import { useRowWindow } from './useRowWindow.ts';
import { useTreeDrag } from './useTreeDrag.ts';

/** The field for a name: a new note or folder inside `id`, or another name for `id` itself. */
interface Naming {
  id: string;
  what: 'note' | 'folder' | 'rename';
}

const TRASH_KEYS = APPLE ? 'mod+backspace' : 'Delete';

/** The tree of areas, folders and notes in the sidebar. */
export default function Explorer() {
  const notes = useNotes();
  const folders = useVault((state) => state.folders);
  const settings = useSettings();
  const openPath = useRoute((state) => (state.route.view === 'note' ? state.route.path : null));

  const [sort, setSort] = useState<Sort>(() => load('tree-sort', 'name'));
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(load<string[]>('tree-open', [])));
  const [chosen, setChosen] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [menu, setMenu] = useState<{ row: TreeRow; anchor: DOMRect } | null>(null);
  const [moving, setMoving] = useState<TreeNode | null>(null);
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => store('tree-sort', sort), [sort]);
  useEffect(() => store('tree-open', [...open]), [open]);

  const tree = useMemo(() => buildTree(notes, folders, settings, sort), [notes, folders, settings, sort]);
  const rows = useMemo(() => visibleRows(tree, open, naming && naming.what !== 'rename' ? naming.id : null), [tree, open, naming]);
  const list = useRowWindow(rows.length);

  const box = useRef<HTMLDivElement>(null);
  const wantsFocus = useRef<string | null>(null);
  const hasFocus = useRef(false);
  const typed = useRef({ text: '', at: 0 });

  /** The tab stop. When its row is gone, the one that took its place. */
  const lastActive = useRef(0);
  const known = rows.findIndex((row) => row.key === chosen);
  const active = known >= 0 ? known : chosen === null ? Math.max(0, rows.findIndex((row) => row.key === openPath)) : Math.min(lastActive.current, rows.length - 1);

  const setFolders = (ids: string[], on: boolean): void => {
    if (ids.length) setOpen((before) => new Set(on ? [...before, ...ids] : [...before].filter((id) => !ids.includes(id))));
  };
  const focusRow = (key: string): void => {
    wantsFocus.current = key;
    setChosen(key);
    refresh();
  };

  // The open note is always in the tree: its folders open, and the list moves only when it is out of sight.
  const shown = useRef<string | null>(null);
  const reveal = useRef<string | null>(null);
  useEffect(() => {
    if (openPath === shown.current) return;
    const trail = openPath ? trailTo(tree, openPath) : [];
    if (!trail) return;
    shown.current = openPath;
    if (!openPath) return;
    markOpened(openPath);
    setFolders(trail.slice(0, -1).map((node) => node.id), true);
    setChosen(openPath);
    reveal.current = openPath;
  }, [openPath, tree]);

  useLayoutEffect(() => {
    lastActive.current = active;
    const at = reveal.current === null ? -1 : rows.findIndex((row) => row.key === reveal.current);
    if (at >= 0) {
      reveal.current = null;
      list.reveal(at, true);
    }
    if (naming || menu || moving) return;
    const wanted = wantsFocus.current === null ? -1 : rows.findIndex((row) => row.key === wantsFocus.current);
    // A focused row that disappears, for example into the trash, hands the focus to its neighbour.
    const lost = hasFocus.current && document.activeElement === document.body;
    if (wanted < 0 && !lost) return;
    if (wanted >= 0) wantsFocus.current = null;
    const next = wanted >= 0 ? wanted : active;
    list.reveal(next);
    box.current!.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus({ preventScroll: true });
  });

  const rowAt = (target: EventTarget): TreeRow | undefined => {
    const index = target instanceof Element && target.closest<HTMLElement>('[data-row]')?.dataset.row;
    return index ? rows[Number(index)] : undefined;
  };

  const startNaming = (id: string, what: Naming['what']): void => {
    if (what !== 'rename' && id !== TOP.id) setFolders([id], true);
    reveal.current = what === 'rename' ? id : `${id}//new`;
    setNaming({ id, what });
  };

  const move = async (node: TreeNode, folder: string): Promise<void> => {
    const to = moveInto(node.path, folder);
    const next = rowAfter(node);
    if (!(await moveNote(node.path, to))) return;
    keepOpen(node, to);
    // Stay here, so the next note can be sorted right away.
    if (next && (hasFocus.current || document.activeElement === document.body)) focusRow(next);
  };

  /** The row that takes the place of a node when it goes. */
  const rowAfter = (node: TreeNode): string | undefined => {
    const at = rows.findIndex((row) => row.key === node.id);
    const inside = rows.slice(at + 1).findIndex((row) => row.level <= rows[at]!.level);
    return (inside < 0 ? rows[at - 1] : rows[at + 1 + inside])?.key;
  };

  /** Folders that were open stay open under their new path. */
  const keepOpen = (node: TreeNode, to: string): void => {
    if (node.kind === 'folder') setOpen((before) => new Set([...before, ...[...before].map((id) => followFolder(id, node.path, to))]));
  };

  const finishNaming = async (name: string | null): Promise<void> => {
    const { id, what } = naming!;
    const node = id === TOP.id ? TOP : trailTo(tree, id)?.at(-1);
    if (!name || !node) {
      setNaming(null);
      if (node && node !== TOP) focusRow(id);
      return;
    }
    if (what === 'rename') {
      const to = await renameNode(node, name);
      if (to && node.kind === 'folder') keepOpen(node, to);
      setNaming(null);
      focusRow(to && node.kind !== 'area' ? to : id);
    } else if (what === 'note') {
      const note = await createNote(node.path, name);
      setNaming(null);
      if (!note) focusRow(id);
    } else {
      const path = join(node.path, name);
      const made = await createFolder(path);
      setNaming(null);
      if (made) setFolders([path], true);
      focusRow(made ? path : id);
    }
  };

  const trash = async (node: TreeNode): Promise<void> => {
    const next = rowAfter(node);
    const gone = node.kind === 'note' ? await trashNote(node.path) : isMovable(node) && (await trashFolder(node));
    // Closing an open note moves the focus to the view that takes its place, so bring it back.
    if (gone && next) focusRow(next);
  };

  const activate = (row: TreeRow, newTab: boolean): void => {
    const { node, kind } = row;
    if (kind === 'empty') {
      if (!node.holdsFiles) startNaming(node.id, 'note');
    } else if (node.kind === 'note') {
      useUi.setState({ drawerOpen: false });
      openNote(node.path, { newTab });
    } else setFolders([node.id], !row.open);
  };

  const openArea = (node: TreeNode): MenuEntry[] => {
    const area = settings.areas.find(({ id }) => areaKey(id) === node.id);
    return area ? [{ label: 'Open the area', icon: Network, run: () => go({ view: 'company', area: area.id }) }] : [];
  };

  const entriesFor = ({ node }: TreeRow): MenuEntry[] => {
    if (node.kind === 'more') return [];
    if (node.kind === 'note') {
      return [
        { label: 'Open in a new tab', icon: SquareArrowOutUpRight, run: () => openNote(node.path, { newTab: true }) },
        '-',
        !ON_PHONE && { label: 'Rename', icon: PencilLine, keys: 'F2', run: () => startNaming(node.id, 'rename') },
        !ON_PHONE && { label: 'Move to…', icon: FolderInput, run: () => setMoving(node) },
        !ON_PHONE && '-',
        !isTemplate(node.path, settings) && { label: 'Show in the brain', icon: Brain, run: () => showInBrain(node.path) },
        { label: 'Copy link', icon: Copy, run: () => copyLink(node.path) },
        !ON_PHONE && '-',
        !ON_PHONE && { label: 'Move to the trash', icon: Trash2, keys: TRASH_KEYS, danger: true, run: () => trash(node) },
      ];
    }
    const add: MenuEntry[] = node.holdsFiles
      ? []
      : [
          { label: 'New note', icon: FilePlus2, run: () => startNaming(node.id, 'note') },
          !ON_PHONE && { label: 'New folder', icon: FolderPlus, run: () => startNaming(node.id, 'folder') },
          !ON_PHONE && '-',
        ];
    if (ON_PHONE) return [...add, ...openArea(node)];
    if (node.fixed) return [...add, { label: 'Change this folder', icon: Settings2, run: () => go({ view: 'settings', section: 'notes' }) }];
    const rename: MenuEntry = { label: 'Rename', icon: PencilLine, keys: 'F2', run: () => startNaming(node.id, 'rename') };
    if (node.kind === 'area') {
      return [...add, ...openArea(node), rename, { label: 'Change the areas', icon: Settings2, run: () => go({ view: 'settings', section: 'areas' }) }];
    }
    return [
      ...add,
      rename,
      { label: 'Move to…', icon: FolderInput, run: () => setMoving(node) },
      !dirname(node.path) &&
        settings.areas.length < MAX_AREAS && {
          label: 'Make it an area',
          icon: Shapes,
          run: () => changeAreas((areas) => [...areas, makeArea(node.name, node.path, areas)], `"${node.name}" is now an area.`),
        },
      '-',
      { label: 'Move to the trash', icon: Trash2, keys: TRASH_KEYS, danger: true, run: () => trash(node) },
    ];
  };

  const openMenu = (row: TreeRow, anchor: DOMRect): void => {
    if (row.kind !== 'node' || row.node.kind === 'more') return;
    setChosen(row.key);
    setMenu({ row, anchor });
  };
  const closeMenu = (): void => {
    if (menu) focusRow(menu.row.key);
    setMenu(null);
  };

  const onClick = (event: MouseEvent): void => {
    const row = rowAt(event.target);
    const button = (event.target as Element).closest<HTMLElement>('[data-act]');
    if (!row || row.kind === 'new' || (event.target as Element).closest('input')) return;
    setChosen(row.key);
    if (button?.dataset.act === 'new') startNaming(row.node.id, 'note');
    else if (button) openMenu(row, button.getBoundingClientRect());
    else activate(row, event.metaKey || event.ctrlKey);
  };

  const onContextMenu = (event: MouseEvent): void => {
    const row = rowAt(event.target);
    if (!row || (event.target as Element).closest('input')) return;
    event.preventDefault();
    // The menu key sends no position.
    const byKey = event.clientX === 0 && event.clientY === 0;
    openMenu(row, byKey ? (event.target as Element).getBoundingClientRect() : new DOMRect(event.clientX, event.clientY - 6, 0, 0));
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement;
    const row = rows[active];
    if (!row || target.matches('input') || event.altKey) return;
    const { key } = event;
    const mod = event.metaKey || event.ctrlKey;
    const onButton = !!target.closest('[data-act]');
    const goTo = (index: number): void => focusRow(rows[Math.min(Math.max(index, 0), rows.length - 1)]!.key);
    const now = Date.now();
    const typing = now - typed.current.at < 700 ? typed.current.text : '';

    if (key === 'F10' && event.shiftKey) openMenu(row, target.getBoundingClientRect());
    else if (key === 'Delete' || (key === 'Backspace' && mod)) {
      if (row.kind === 'node' && !ON_PHONE) void trash(row.node);
    } else if ((key === 'Enter' || (key === ' ' && !typing)) && !onButton) activate(row, mod);
    else if (mod) return;
    else if (key === 'ArrowDown') goTo(active + 1);
    else if (key === 'ArrowUp') goTo(active - 1);
    else if (key === 'Home') goTo(0);
    else if (key === 'End') goTo(rows.length - 1);
    else if (key === 'ArrowRight' && !onButton) {
      if (row.open) goTo(active + 1);
      else if (row.open === false) setFolders([row.key], true);
    } else if (key === 'ArrowLeft') {
      if (onButton) focusRow(row.key);
      else if (row.open) setFolders([row.key], false);
      else if (row.parent >= 0) goTo(row.parent);
    } else if (key === 'F2') {
      if (!ON_PHONE && row.kind === 'node' && (row.node.kind === 'area' || isMovable(row.node))) startNaming(row.key, 'rename');
    } else if (key === '*') setFolders(rows.filter((other) => other.parent === row.parent && other.open === false).map((other) => other.key), true);
    else if (key.length === 1 && !(key === ' ' && onButton)) {
      typed.current = { text: typing + key, at: now };
      const next = rowByLetters(rows, active, typed.current.text);
      if (next) focusRow(next.key);
    } else return;
    event.preventDefault();
  };

  const { dragged, target, handlers } = useTreeDrag({
    rows,
    scroller: list.scroller,
    rowAt,
    setFolders,
    onMove: (node, folder) => void move(node, folder.path),
  });
  const targetStart = target === null ? -1 : rows.findIndex((row) => row.key === target);
  const isTarget = (index: number): boolean => {
    if (targetStart < 0 || index < targetStart) return false;
    for (let at = index; at >= 0; at = rows[at]!.parent) if (at === targetStart) return true;
    return false;
  };

  // Rows on screen, plus the ones that must stay: with the focus, with the name field, or being dragged.
  const drawn = new Set<number>();
  for (let index = list.first; index < list.last; index++) drawn.add(index);
  rows.forEach((row, index) => {
    if (index === active || row.kind === 'new' || row.key === dragged || (naming?.what === 'rename' && row.key === naming.id)) drawn.add(index);
  });

  const nameRow = (row: TreeRow, index: number) => {
    const { node } = row;
    const rename = naming!.what === 'rename';
    const kind = rename ? (node.kind as 'note' | 'folder' | 'area') : naming!.what === 'note' ? 'note' : 'folder';
    return (
      <NameRow
        key={`${row.key}//name`}
        row={row}
        index={index}
        top={index * list.height}
        label={rename ? `New name for ${node.name}` : kind === 'note' ? 'Name of the note' : 'Name of the folder'}
        value={rename ? node.name : ''}
        check={(name) => nameProblem(kind, name, rename ? dirname(node.path) : node.path, rename ? node : undefined)}
        onDone={finishNaming}
      />
    );
  };

  // The menu closes without giving the focus back, so these hand it to the tree.
  const stay = (): void => focusRow(rows[active]!.key);
  const pickSort = (value: Sort, label: string): MenuEntry => ({ label, checked: sort === value, run: () => (setSort(value), stay()) });

  return (
    <section className={css.explorer} aria-labelledby="explorer-title">
      <div className={css.head}>
        <h2 id="explorer-title">Notes</h2>
        <Menu
          label="Options for the notes"
          align="end"
          entries={[
            { label: 'New note in the inbox', icon: FilePlus2, run: () => startNaming(tree.find((node) => node.path === settings.folders.inbox)?.id ?? TOP.id, 'note') },
            !ON_PHONE && { label: 'New folder', icon: FolderPlus, run: () => startNaming(TOP.id, 'folder') },
            '-',
            { heading: 'Sort notes' },
            pickSort('name', 'By name'),
            pickSort('edited', 'By last edited'),
            '-',
            { label: 'Close all folders', icon: ListCollapse, disabled: !open.size, run: () => (setOpen(new Set()), stay()) },
            !ON_PHONE && { label: 'Change the areas', icon: Settings2, run: () => go({ view: 'settings', section: 'areas' }) },
          ]}
        >
          <IconButton label="Sort and more" icon={Ellipsis} size="small" />
        </Menu>
      </div>
      <div ref={list.scroller} className={css.scroller} onScroll={list.onScroll} {...handlers}>
        <div ref={list.probe} className={css.probe} aria-hidden />
        <div
          ref={box}
          role="tree"
          aria-label="Notes"
          className={css.tree}
          style={{ height: rows.length * list.height }}
          onClick={onClick}
          onAuxClick={(event) => {
            const row = event.button === 1 ? rowAt(event.target) : undefined;
            if (row?.kind === 'node' && row.node.kind === 'note') activate(row, true);
          }}
          onContextMenu={onContextMenu}
          onKeyDown={onKeyDown}
          onFocus={(event) => {
            hasFocus.current = true;
            const row = rowAt(event.target);
            if (row && row.kind !== 'new') setChosen(row.key);
          }}
          onBlur={(event) => {
            hasFocus.current = event.currentTarget.contains(event.relatedTarget);
          }}
        >
          {[...drawn]
            .sort((a, b) => a - b)
            .map((index) => {
              const row = rows[index]!;
              if (row.kind === 'new' || (naming?.what === 'rename' && row.key === naming.id)) return nameRow(row, index);
              return (
                <Row
                  key={row.key}
                  row={row}
                  index={index}
                  top={index * list.height}
                  active={index === active}
                  current={row.key === openPath}
                  target={isTarget(index)}
                  dragged={row.key === dragged}
                />
              );
            })}
        </div>
      </div>
      {menu && <MenuList label={`Options for ${menu.row.node.name}`} entries={entriesFor(menu.row)} anchor={menu.anchor} onClose={closeMenu} />}
      {moving && (
        <MoveDialog
          node={moving}
          onClose={() => setMoving(null)}
          onMove={(folder) => {
            setMoving(null);
            void move(moving, folder);
          }}
        />
      )}
    </section>
  );
}
