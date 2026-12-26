import { Brain, ChevronDown, Hammer, Inbox, ListTodo, MoonStar, Network, PanelLeft, Puzzle, Search, Settings2, SquarePen, Stamp, SunMedium, Unplug, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, type FocusEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { inboxNotes, isTemplate, useVault, type VaultState } from '../store/vault.ts';
import { useRuns, waitingRuns } from '../store/runs.ts';
import { openCapture, openPalette, toggleSidebar, useUi } from '../store/ui.ts';
import { updateSettings } from '../store/actions.ts';
import Explorer from '../features/explorer/index.tsx';
import { usePlugins } from '../features/plugins/host.ts';
import { today } from '../lib/time.ts';
import { A, Button, IconButton, Kbd, Menu, Tip } from '../ui/index.ts';
import { commandKeys } from './commands.ts';
import { go, useRoute, type Route, type ViewId } from './router.ts';
import css from './shell.module.css';

/** Open tasks that are due today or late. */
const dueCount = (state: VaultState): number => {
  const now = today();
  let count = 0;
  for (const note of state.notes.values()) {
    if (isTemplate(note.path, state.settings)) continue;
    for (const task of note.tasks) if (!task.done && task.due !== null && task.due <= now) count++;
  }
  return count;
};

interface ItemProps {
  to: Route;
  icon: LucideIcon;
  label: string;
  count?: number;
  /** What the number means, for screen readers and the tooltip: "4 tasks due". */
  meaning?: string;
}

function Item({ to, icon: Icon, label, count, meaning }: ItemProps) {
  const current = useRoute(({ route }) => route.view === to.view && (to.view !== 'plugin' || (route.view === 'plugin' && route.id === to.id)));
  return (
    <li>
      <Tip text={meaning ?? label} keys={commandKeys(`go-${to.view satisfies ViewId}`)} side="right">
        <A to={to} className={css.item} aria-current={current ? 'page' : undefined}>
          <Icon size={17} strokeWidth={1.75} aria-hidden />
          <span>{label}</span>
          {!!count && (
            <span className={css.count}>
              {count}
              {meaning && <span className="sr-only">{meaning.replace(/^\d+/, '')}</span>}
            </span>
          )}
        </A>
      </Tip>
    </li>
  );
}

const plural = (count: number, one: string, many: string): string | undefined => (count ? `${count} ${count === 1 ? one : many}` : undefined);

/** On small screens the sidebar covers the view, so the focus goes into it and comes back. */
function useDrawerFocus() {
  const drawerOpen = useUi((state) => state.drawerOpen);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drawerOpen) return;
    const before = document.activeElement;
    box.current?.focus({ preventScroll: true });
    return () => {
      const lost = document.activeElement === document.body || box.current?.contains(document.activeElement);
      if (lost && before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [drawerOpen]);
  const onBlur = (event: FocusEvent): void => {
    // Tab moved past the end. Menus and dialogs of the sidebar live elsewhere and do not count.
    if (drawerOpen && event.relatedTarget?.closest(`main, .${css.bar}`)) useUi.setState({ drawerOpen: false });
  };
  return { ref: box, onBlur, tabIndex: drawerOpen ? -1 : undefined };
}

/** Pages of plugins that are switched on. Their content changes often, so this only looks at the names. */
function PluginItems() {
  const names = usePlugins(useShallow(({ pages }) => Object.entries(pages).flatMap(([id, { title }]) => [id, title])));
  return names.map((id, i) => i % 2 === 0 && <Item key={id} to={{ view: 'plugin', id }} icon={Puzzle} label={names[i + 1]!} />);
}

export function Sidebar() {
  const name = useVault((state) => state.info.name);
  const demo = useVault((state) => state.info.demo);
  const online = useVault((state) => state.online);
  const due = useVault(dueCount);
  const inbox = useVault((state) => inboxNotes(state).length);
  const waiting = useRuns((state) => waitingRuns(state).length);
  const light = document.documentElement.dataset.theme === 'light';
  const drawer = useDrawerFocus();

  return (
    <div className={css.sidebar} id="sidebar" {...drawer}>
      <div className={css.top}>
        <div className={css.brand}>
          <Menu
            label="Workspace"
            entries={[
              { label: 'Settings', icon: Settings2, keys: commandKeys('go-settings'), run: () => go({ view: 'settings' }) },
              light
                ? { label: 'Use the dark theme', icon: MoonStar, run: () => updateSettings({ theme: 'dark' }) }
                : { label: 'Use the light theme', icon: SunMedium, run: () => updateSettings({ theme: 'light' }) },
            ]}
          >
            <button type="button" className={css.company}>
              <span className="truncate">{name}</span>
              <ChevronDown size={14} strokeWidth={2} aria-hidden />
            </button>
          </Menu>
          <IconButton label="Hide the sidebar" icon={PanelLeft} keys={commandKeys('sidebar')} onClick={toggleSidebar} />
        </div>
        <button type="button" className={css.find} onClick={() => openPalette()}>
          <Search size={15} strokeWidth={1.75} aria-hidden />
          <span>Find anything</span>
          <Kbd keys="mod+k" />
        </button>
        <Button icon={SquarePen} onClick={() => openCapture()}>
          Capture a thought
        </Button>
      </div>

      <nav className={css.nav} aria-label="Views">
        <ul>
          <Item to={{ view: 'brain' }} icon={Brain} label="Brain" />
          <Item to={{ view: 'company' }} icon={Network} label="Company" />
          <Item to={{ view: 'today' }} icon={ListTodo} label="Today" count={due} meaning={plural(due, 'task due', 'tasks due')} />
          <Item to={{ view: 'tidy' }} icon={Inbox} label="Tidy up" count={inbox} meaning={plural(inbox, 'note to sort', 'notes to sort')} />
          <Item to={{ view: 'skills' }} icon={Hammer} label="Skills" />
          <Item to={{ view: 'review' }} icon={Stamp} label="Waiting for you" count={waiting} meaning={plural(waiting, 'draft to approve', 'drafts to approve')} />
          <PluginItems />
        </ul>
      </nav>

      <div className={css.tree}>
        <Explorer />
      </div>

      {(!online || demo) && (
        <div className={css.foot}>
          {!online ? (
            <p className={css.offline} role="status">
              <Unplug size={15} strokeWidth={1.75} aria-hidden />
              Atlas stopped. Start it again in the terminal. This page reconnects by itself.
            </p>
          ) : (
            <p className={css.offline}>This is a sample company. Changes are not kept.</p>
          )}
        </div>
      )}
    </div>
  );
}
