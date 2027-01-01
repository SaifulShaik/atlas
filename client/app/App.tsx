import { AudioLines, Menu as MenuIcon, PanelLeft, Search, SquarePen } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Capture from '../features/capture/index.tsx';
import Palette from '../features/palette/index.tsx';
import { startPlugins, usePlugins } from '../features/plugins/host.ts';
import { useWorkspaceCommands } from '../features/workspaces/commands.ts';
import { cx } from '../lib/cx.ts';
import { ON_PHONE } from '../lib/phone.ts';
import { buddyApp, hasBuddy, hasDesk, hasHome, hasWindows, isSideWindow, windowsApp, type BuddyWish } from '../lib/macApp.ts';
import { callTalk, openCapture, openPalette, toggleSidebar, toggleTalk, useUi } from '../store/ui.ts';
import { useVault } from '../store/vault.ts';
import { AREAS_VIEW, DEFECTS_VIEW, greet, useWorkspaces } from '../store/workspaces.ts';
import { DialogHost, Toasts } from '../ui/Dialog.tsx';
import { Button, Empty, IconButton, Skeleton } from '../ui/index.ts';
import { commandKeys, listenForKeys } from './commands.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { connect, loadVault } from './live.ts';
import { toHref, useIsHome, useRoute } from './router.ts';
import css from './shell.module.css';
import { Sidebar } from './Sidebar.tsx';
import { useTheme } from './theme.ts';
import { renderView } from './views.tsx';

const RunDialog = lazy(() => import('../features/skills/RunDialog.tsx'));
const LinkPreview = lazy(() => import('../features/notes/LinkPreview.tsx'));
const AddWorkspace = lazy(() => import('../features/workspaces/AddWorkspace.tsx'));
const CheckInHint = lazy(() => import('../features/talk/CheckInHint.tsx'));
const Talk = lazy(() => import('../features/talk/index.tsx'));
const Welcome = lazy(() => import('../features/welcome/index.tsx'));

const TITLES: Record<string, string> = { brain: 'Brain', today: 'Today', start: 'Your day', calendar: 'Calendar', tidy: 'Tidy up', subscriptions: 'Subscriptions', skills: 'Skills', review: 'Waiting for you', search: 'Search', settings: 'Settings', plugin: 'Plugin' };

function Shell() {
  useWorkspaceCommands();
  const route = useRoute((state) => state.route);
  const { name, kind } = useVault((state) => state.info);
  const { sidebarOpen, drawerOpen, palette, capture, run, talk, aside } = useUi();
  const asks = useVault(({ settings }) => !!(settings.talk.morning || settings.talk.evening));
  const main = useRef<HTMLElement>(null);
  const isHome = useIsHome();
  const isDay = route.view === 'start';
  const isStage = (isHome || isDay) && !!talk && !aside && !ON_PHONE;
  // The menu of the Mac app.
  useEffect(() => {
    const open = (event: Event): void => {
      const words = (event as CustomEvent<unknown>).detail;
      if (typeof words === 'string') callTalk(words);
      else toggleTalk();
    };
    addEventListener('atlas:talk', open);
    return () => removeEventListener('atlas:talk', open);
  }, []);
  // The little figure of the Mac app, which shows a conversation beside other apps.
  useEffect(() => {
    if (!hasBuddy()) return;
    const hear = (event: Event): void => void import('../features/talk/buddy.ts').then(({ obey }) => obey((event as CustomEvent<BuddyWish>).detail));
    addEventListener('atlas:buddy', hear);
    void buddyApp.ready();
    // What was due while Atlas was closed.
    if (hasDesk()) void import('../features/talk/orders.ts').then(({ followOrders }) => followOrders());
    return () => removeEventListener('atlas:buddy', hear);
  }, []);
  // Somebody came home. The Mac has said hello, and the conversation goes on here.
  useEffect(() => {
    if (!hasHome()) return;
    const greet = (): void => void import('../features/talk/home.ts').then(async ({ takeGreeting }) => {
      const greeted = await takeGreeting();
      if (!greeted) return;
      const aside = hasBuddy() && !useUi.getState().talk && (await buddyApp.status()).mode !== 'never';
      useUi.setState({ talk: true, greeted, ...(aside && { aside }) });
    });
    greet();
    addEventListener('atlas:home', greet);
    return () => removeEventListener('atlas:home', greet);
  }, []);
  const first = useRef(true);
  const plugin = usePlugins((state) => (route.view === 'plugin' ? state.pages[route.id]?.title : undefined));
  const title = route.view === 'note' ? route.path.replace(/^.*\/|\.md$/g, '') : (plugin ?? (route.view === 'company' ? AREAS_VIEW[kind] : route.view === 'defects' ? DEFECTS_VIEW[kind] : TITLES[route.view]!));

  useEffect(() => {
    document.title = `${title} · ${name}`;
  }, [title, name]);

  // A new view starts at its own beginning for keyboards and screen readers.
  useEffect(() => {
    if (first.current) first.current = false;
    else if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true });
  }, [route.view]);

  useEffect(() => {
    if (!drawerOpen) return;
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') useUi.setState({ drawerOpen: false });
    };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [drawerOpen]);

  return (
    <div className={cx(css.shell, !sidebarOpen && css.collapsed, drawerOpen && css.drawer, isStage && css.stage)}>
      <a className={css.skip} href="#main" onClick={(event) => (event.preventDefault(), main.current?.focus())}>
        Skip to the content
      </a>
      <Sidebar />
      {drawerOpen && <div className={css.scrim} onClick={() => useUi.setState({ drawerOpen: false })} />}
      <div className={css.bar}>
        <IconButton label="Open the menu" icon={MenuIcon} aria-expanded={drawerOpen} aria-controls="sidebar" onClick={() => useUi.setState({ drawerOpen: true })} />
        <strong className="truncate">{title}</strong>
        <IconButton label="Find anything" icon={Search} onClick={() => openPalette()} />
        <IconButton label="Capture a thought" icon={SquarePen} onClick={() => openCapture()} />
        {!ON_PHONE && <IconButton label="Talk to Atlas" icon={AudioLines} aria-expanded={!!talk && !aside} onClick={toggleTalk} />}
      </div>
      <main className={css.main}>
        {!sidebarOpen && (
          <div className={css.expand}>
            <IconButton label="Show the sidebar" icon={PanelLeft} keys={commandKeys('sidebar')} onClick={toggleSidebar} />
          </div>
        )}
        <section ref={main} id="main" tabIndex={-1} aria-label={title}>
          <ErrorBoundary resetKey={toHref(route)}>
            <Suspense fallback={null}>{renderView(route)}</Suspense>
          </ErrorBoundary>
        </section>
      </main>
      {/* Not next to parts that load later: they would hold it back, and the first letters would be lost. */}
      {palette && <Palette />}
      {capture && <Capture />}
      <Suspense fallback={null}>
        {run && <RunDialog />}
        <LinkPreview />
      </Suspense>
      <Suspense fallback={null}>{ON_PHONE ? null : talk ? <Talk isStage={isStage} isDay={isDay} /> : asks && !isSideWindow && <CheckInHint />}</Suspense>
    </div>
  );
}

export function App() {
  const { status, error, info } = useVault();
  const adding = useWorkspaces((state) => state.adding);
  const [welcomed, setWelcomed] = useState(false);
  const welcome = info.firstRun && !welcomed;
  useTheme();
  useEffect(connect, []);
  useEffect(() => (welcome ? undefined : listenForKeys()), [welcome]);
  useEffect(() => {
    if (status !== 'ready') return;
    if (hasWindows()) void windowsApp.restore();
    if (!ON_PHONE) startPlugins();
    greet();
  }, [status]);

  if (status === 'loading') {
    return (
      <div className={css.boot}>
        <Skeleton lines={3} label="Opening your notes" />
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div className={css.boot}>
        <Empty title="Atlas could not open your notes" actions={<Button variant="primary" onClick={() => void loadVault()}>Try again</Button>}>
          {error}
        </Empty>
      </div>
    );
  }
  return (
    <>
      {welcome ? (
        <Suspense fallback={null}>
          <Welcome onDone={() => setWelcomed(true)} />
        </Suspense>
      ) : (
        <Shell />
      )}
      {adding && (
        <Suspense fallback={null}>
          <AddWorkspace />
        </Suspense>
      )}
      <DialogHost />
      <Toasts />
    </>
  );
}
