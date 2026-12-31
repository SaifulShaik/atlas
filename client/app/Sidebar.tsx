import { AudioLines, Brain, CalendarRange, ChevronDown, ChevronRight, Dumbbell, Hammer, Inbox, ListTodo, type LucideIcon, MessageCircleQuestionMark, MoonStar, Network, PanelLeft, Plus, Puzzle, Repeat, Search, Settings2, Smartphone, SquarePen, Stamp, Sunrise, SunMedium, TriangleAlert, Unplug, Wallet } from 'lucide-react';
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { inboxNotes, isTemplate, useVault, type VaultState } from '../store/vault.ts';
import { usePlans } from '../store/life.ts';
import { usePhone } from '../store/phone.ts';
import { useOpenDefects } from '../store/records.ts';
import { useRuns, waitingRuns } from '../store/runs.ts';
import { openCapture, openPalette, toggleSidebar, toggleTalk, useUi } from '../store/ui.ts';
import { updateSettings } from '../store/actions.ts';
import { AREAS_VIEW, defectCount, DEFECTS_VIEW, KIND, loadWorkspaces, openAddWorkspace, OVER, switchTo, useKind, useWorkspaces } from '../store/workspaces.ts';
import Explorer from '../features/explorer/index.tsx';
import { usePlugins } from '../features/plugins/host.ts';
import { ON_PHONE, ONLY_ON_COMPUTER } from '../lib/phone.ts';
import { load, store } from '../lib/storage.ts';
import { today } from '../lib/time.ts';
import { A, IconButton, Menu, Tip, type MenuEntry } from '../ui/index.ts';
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
  if (ON_PHONE && ONLY_ON_COMPUTER.has(to.view)) return null;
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

const REMEMBERED = 'more-views';
/** Views behind "More". */
const RARE = new Set<ViewId>(['tidy', 'ask', 'skills', 'defects', 'subscriptions', 'money', 'fitness', 'plugin']);

/** What is used now and then. Opens by itself while one of its views is open, so that it is always clear where one is. */
function More({ children }: { children: ReactNode }) {
  const [kept, setKept] = useState(() => load(REMEMBERED, false));
  const isInside = useRoute(({ route }) => RARE.has(route.view));
  const open = kept || isInside;
  const toggle = (): void => {
    setKept(!open);
    store(REMEMBERED, !open);
  };
  return (
    <>
      <button type="button" className={css.item} aria-expanded={open} aria-controls="more-views" disabled={isInside && !kept} onClick={toggle}>
        <ChevronRight size={17} strokeWidth={1.75} aria-hidden />
        <span>More</span>
      </button>
      <ul id="more-views" hidden={!open}>
        {children}
      </ul>
    </>
  );
}

/** The name of the open workspace with its kind in words, and the way to the other ones. */
function WorkspaceMenu() {
  const { name, kind, demo, workspace } = useVault((state) => state.info);
  const list = useWorkspaces((state) => state.list);
  const light = document.documentElement.dataset.theme === 'light';
  if (ON_PHONE) {
    return (
      <p className={css.company}>
        <span className="truncate">{name}</span>
        <small>{KIND[kind]}</small>
      </p>
    );
  }
  const entries: MenuEntry[] = [
    ...list.map(({ id, name: label, kind: what, missing }) => ({ label, detail: missing ? 'Folder is missing' : KIND[what], checked: id === workspace, run: () => switchTo(id) })),
    !!list.length && { label: 'Add a workspace', icon: Plus, run: openAddWorkspace },
    !!list.length && '-',
    { label: 'Settings', icon: Settings2, keys: commandKeys('go-settings'), run: () => go({ view: 'settings' }) },
    light
      ? { label: 'Use the dark theme', icon: MoonStar, run: () => updateSettings({ theme: 'dark' }) }
      : { label: 'Use the light theme', icon: SunMedium, run: () => updateSettings({ theme: 'light' }) },
  ];
  return (
    <Menu label="Workspace" entries={entries}>
      <button type="button" className={css.company} onFocus={() => void loadWorkspaces()}>
        <span className="truncate">{name}</span>
        <small>{demo ? 'Sample' : KIND[kind]}</small>
        <ChevronDown size={14} strokeWidth={2} aria-hidden />
      </button>
    </Menu>
  );
}

/** The way in for phones is never open without a word. */
function PhoneNote() {
  const access = usePhone((state) => state.phone?.access);
  if (!access?.on) return null;
  return (
    <A to={{ view: 'settings', section: 'phone' }} className={css.offline}>
      <Smartphone size={15} strokeWidth={1.75} aria-hidden />
      {access.home ? 'Connected phones in this Wi-Fi can open Atlas.' : 'Phones cannot come in right now.'}
    </A>
  );
}

/** Opens the conversation from anywhere, and ends it. */
function TalkButton() {
  const open = useUi((state) => !!state.talk);
  const start = (): void => {
    useUi.setState({ drawerOpen: false });
    toggleTalk();
  };
  return ON_PHONE ? null : <IconButton label="Talk to Atlas" icon={AudioLines} keys={commandKeys('talk')} aria-expanded={open} onClick={start} />;
}

export function Sidebar() {
  const demo = useVault((state) => state.info.demo);
  const online = useVault((state) => state.online);
  const over = useVault((state) => state.over);
  const kind = useKind();
  const trains = usePlans().length > 0;
  const due = useVault(dueCount);
  const inbox = useVault((state) => inboxNotes(state).length);
  const waiting = useRuns((state) => waitingRuns(state).length);
  const defects = useOpenDefects();
  const phoneOn = usePhone((state) => !!state.phone?.access.on);
  const drawer = useDrawerFocus();

  return (
    <div className={css.sidebar} id="sidebar" {...drawer}>
      <div className={css.top}>
        <div className={css.brand}>
          <WorkspaceMenu />
          <IconButton label="Hide the sidebar" icon={PanelLeft} keys={commandKeys('sidebar')} onClick={toggleSidebar} />
        </div>
        <div className={css.tell}>
          <button type="button" className={css.find} onClick={() => openPalette()}>
            <Search size={15} strokeWidth={1.75} aria-hidden />
            <span>Find anything</span>
          </button>
          <IconButton label="Capture a thought" icon={SquarePen} keys={commandKeys('capture')} onClick={() => openCapture()} />
          <TalkButton />
        </div>
      </div>

      <nav className={css.nav} aria-label="Views">
        <ul>
          <Item to={{ view: 'brain' }} icon={Brain} label="Brain" />
          <Item to={{ view: 'today' }} icon={ListTodo} label="Today" count={due} meaning={plural(due, 'task due', 'tasks due')} />
          <Item to={{ view: 'start' }} icon={Sunrise} label="Your day" />
          <Item to={{ view: 'calendar' }} icon={CalendarRange} label="Calendar" />
          <Item to={{ view: 'company' }} icon={Network} label={AREAS_VIEW[kind]} />
          <Item to={{ view: 'review' }} icon={Stamp} label="Waiting for you" count={waiting} meaning={plural(waiting, 'draft to approve', 'drafts to approve')} />
        </ul>
        <More>
          <Item to={{ view: 'tidy' }} icon={Inbox} label="Tidy up" count={inbox} meaning={plural(inbox, 'note to sort', 'notes to sort')} />
          <Item to={{ view: 'defects' }} icon={TriangleAlert} label={DEFECTS_VIEW[kind]} count={defects} meaning={defects ? defectCount(defects, kind) : undefined} />
          <Item to={{ view: 'money' }} icon={Wallet} label="Money" />
          <Item to={{ view: 'subscriptions' }} icon={Repeat} label="Subscriptions" />
          {(kind === 'personal' || trains) && <Item to={{ view: 'fitness' }} icon={Dumbbell} label="Fitness" />}
          <Item to={{ view: 'ask' }} icon={MessageCircleQuestionMark} label="Ask Atlas" />
          <Item to={{ view: 'skills' }} icon={Hammer} label="Skills" />
          <PluginItems />
        </More>
      </nav>

      <div className={css.tree}>
        <Explorer />
      </div>

      {(!online || demo || phoneOn) && (
        <div className={css.foot}>
          {over ? (
            <p className={css.offline} role="status">
              <Unplug size={15} strokeWidth={1.75} aria-hidden />
              {OVER}
            </p>
          ) : !online ? (
            <p className={css.offline} role="status">
              <Unplug size={15} strokeWidth={1.75} aria-hidden />
              {ON_PHONE ? 'Your computer does not answer. Atlas must run there, and both must be in the same Wi-Fi.' : 'Atlas stopped. Start it again in the terminal.'} This page reconnects by itself.
            </p>
          ) : (
            demo && <p className={css.offline}>This is a sample company. Changes are not kept.</p>
          )}
          {online && <PhoneNote />}
        </div>
      )}
    </div>
  );
}
