import { Plus, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { dirname, titleOf } from '../../../shared/paths.ts';
import { commandKeys } from '../../app/commands.ts';
import { cx } from '../../lib/cx.ts';
import { createNote } from '../../store/actions.ts';
import { closeTab, openNote, useTabs } from '../../store/tabs.ts';
import { useUi } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { IconButton, MenuList } from '../../ui/index.ts';
import { useUnsaved } from './session.ts';
import css from './tabs.module.css';

function moveTab(path: NotePath, to: number): void {
  useTabs.setState(({ tabs }) => {
    const others = tabs.filter((tab) => tab !== path);
    return { tabs: others.toSpliced(Math.max(0, Math.min(to, others.length)), 0, path) };
  });
}

function closeOthers(path: NotePath): void {
  openNote(path);
  useTabs.setState({ tabs: [path], last: path });
}

/** Two notes with the same name also show the folder that tells them apart. */
function folderHint(path: NotePath, tabs: NotePath[]): string | null {
  const twins = tabs.filter((tab) => tab !== path && titleOf(tab).toLowerCase() === titleOf(path).toLowerCase());
  if (!twins.length) return null;
  const folder = dirname(path);
  const last = folder.slice(folder.lastIndexOf('/') + 1);
  const enough = twins.every((twin) => dirname(twin).slice(dirname(twin).lastIndexOf('/') + 1) !== last);
  return (enough ? last : folder) || 'top folder';
}

export function Tabs({ path }: { path: NotePath }) {
  const tabs = useTabs((state) => state.tabs);
  const sidebarOpen = useUi((state) => state.sidebarOpen);
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ path: NotePath; anchor: DOMRect } | null>(null);

  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [path, tabs.length]);

  const onKeyDown = (event: KeyboardEvent): void => {
    const at = tabs.indexOf(path);
    const target = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (target !== undefined) {
      event.preventDefault();
      if (event.shiftKey) {
        moveTab(path, target);
        return;
      }
      const next = tabs.at(target % tabs.length)!;
      openNote(next, { replace: true });
      // The tab exists already, so it can take focus before the note is on screen.
      list.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next)}"]`)?.focus();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      closeTab(path);
    }
  };

  const at = menu ? tabs.indexOf(menu.path) : -1;
  return (
    <div className={cx(css.row, !sidebarOpen && css.indented, tabs.length < 2 && css.single)}>
      <div
        ref={list}
        role="tablist"
        aria-label="Open notes"
        className={css.list}
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {tabs.map((tab) => (
          <Tab key={tab} path={tab} active={tab === path} hint={folderHint(tab, tabs)} onMenu={(anchor) => setMenu({ path: tab, anchor })} />
        ))}
      </div>
      <IconButton label="New note" icon={Plus} keys={commandKeys('new-note')} className={css.add} onClick={() => createNote(useVault.getState().settings.folders.inbox, 'Untitled', '', { newTab: true })} />
      {menu && at >= 0 && (
        <MenuList
          label={`Tab "${titleOf(menu.path)}"`}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Close', run: () => closeTab(menu.path) },
            { label: 'Close the others', disabled: tabs.length < 2, run: () => closeOthers(menu.path) },
            '-',
            { label: 'Move left', disabled: at === 0, run: () => moveTab(menu.path, at - 1) },
            { label: 'Move right', disabled: at === tabs.length - 1, run: () => moveTab(menu.path, at + 1) },
          ]}
        />
      )}
    </div>
  );
}

interface TabProps {
  path: NotePath;
  active: boolean;
  hint: string | null;
  onMenu: (anchor: DOMRect) => void;
}

function Tab({ path, active, hint, onMenu }: TabProps) {
  const unsaved = useUnsaved(path);
  const title = titleOf(path);
  const drag = useDrag(path);
  return (
    <div
      role="presentation"
      className={cx(css.tab, active && css.active)}
      title={path}
      {...drag}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        closeTab(path);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(new DOMRect(event.clientX, event.clientY, 0, 0));
      }}
    >
      <button
        type="button"
        role="tab"
        data-tab={path}
        aria-selected={active}
        aria-controls={active ? 'note' : undefined}
        tabIndex={active ? 0 : -1}
        onClick={() => openNote(path)}
      >
        <span className="truncate">{title}</span>
        {hint && <span className={cx(css.hint, 'truncate')}>{hint}</span>}
        {unsaved && <span className="sr-only">, not saved yet</span>}
      </button>
      {/* Keyboards close a tab with Delete, so this stays out of the way of screen readers. */}
      <button type="button" className={cx(css.close, unsaved && css.unsaved)} tabIndex={-1} aria-hidden title="Close" onClick={() => closeTab(path)}>
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Dragging a tab sideways. The other tabs make room while it moves. */
function useDrag(path: NotePath) {
  const dragged = useRef(false);
  return {
    onPointerDown(event: PointerEvent<HTMLDivElement>): void {
      dragged.current = false;
      if (event.button !== 0 || event.pointerType === 'touch' || (event.target as Element).closest(`.${css.close}`)) return;
      const tab = event.currentTarget;
      const all = [...tab.parentElement!.children] as HTMLElement[];
      const rects = all.map((element) => element.getBoundingClientRect());
      const from = all.indexOf(tab);
      const own = rects[from]!;
      const { clientX: start } = event;
      let to = from;
      const abort = new AbortController();
      const { signal } = abort;

      const reset = (): void => {
        abort.abort();
        for (const element of all) element.style.removeProperty('translate');
        delete tab.dataset.dragging;
      };
      addEventListener(
        'pointermove',
        ({ clientX }) => {
          const by = clientX - start;
          if (!dragged.current && Math.abs(by) < 5) return;
          dragged.current = true;
          tab.dataset.dragging = '';
          tab.style.translate = `${by}px`;
          const centre = own.left + own.width / 2 + by;
          to = rects.filter((rect, i) => i !== from && rect.left + rect.width / 2 < centre).length;
          all.forEach((element, i) => {
            if (i === from) return;
            const shift = i > from && i <= to ? -own.width : i < from && i >= to ? own.width : 0;
            element.style.translate = `${shift}px`;
          });
        },
        { signal },
      );
      addEventListener('keydown', (key) => key.key === 'Escape' && reset(), { signal });
      addEventListener('pointercancel', reset, { signal });
      addEventListener(
        'pointerup',
        () => {
          reset();
          if (dragged.current && to !== from) moveTab(path, to);
        },
        { signal },
      );
    },
    onClickCapture(event: { stopPropagation: () => void; preventDefault: () => void }): void {
      if (!dragged.current) return;
      dragged.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}
