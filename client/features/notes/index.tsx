import '@fontsource-variable/instrument-sans/wght-italic.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { dirname, titleOf } from '../../../shared/paths.ts';
import { cx } from '../../lib/cx.ts';
import { attempt, createNote } from '../../store/actions.ts';
import { closeTab, hasActed, hasMoved, openNote, useTabs } from '../../store/tabs.ts';
import { NARROW, toggleSidePanel, useUi } from '../../store/ui.ts';
import { useGraph, useSettings, useVault } from '../../store/vault.ts';
import { Button, Empty, Problem, Skeleton } from '../../ui/index.ts';
import { useNoteCommands } from './commands.ts';
import { Conflict } from './Conflict.tsx';
import { Editor } from './editor/Editor.tsx';
import { Header } from './Header.tsx';
import { Mover } from './Mover.tsx';
import css from './notes.module.css';
import { SidePanel } from './panel/SidePanel.tsx';
import { FirstProperty, Properties } from './properties/Properties.tsx';
import { Reading } from './Reading.tsx';
import { useInfo, useSession, type Session } from './session.ts';
import { Tabs } from './Tabs.tsx';
import { isNew, Title } from './Title.tsx';

let firstNote = true;

/** Makes sure the note in the address has a tab. Links add theirs themselves; the back button does not. */
function useTab(path: NotePath): void {
  useLayoutEffect(() => {
    const { tabs, last } = useTabs.getState();
    const at = firstNote || last === null ? -1 : tabs.indexOf(last);
    firstNote = false;
    if (tabs.includes(path)) useTabs.setState({ last: path });
    else useTabs.setState({ tabs: at < 0 ? [...tabs, path] : tabs.with(at, path), last: path });
  }, [path]);
}

export default function NotesView({ path }: { path: NotePath; line?: number }) {
  useTab(path);
  const session = useSession(path);
  return (
    <div className={css.view}>
      <Tabs path={path} />
      <Note session={session} path={path} />
      <Mover />
    </div>
  );
}

const narrow = matchMedia(NARROW);
const onNarrow = (tell: () => void): (() => void) => {
  narrow.addEventListener('change', tell);
  return () => narrow.removeEventListener('change', tell);
};

function Note({ session, path }: { session: Session; path: NotePath }) {
  const { phase, problem, status, reading } = useInfo(session, (info) => info);
  const over = useSyncExternalStore(onNarrow, () => narrow.matches);
  const panelOpen = useUi(({ sidePanelOpen, sidePanelOver }) => (over ? sidePanelOver : sidePanelOpen));
  const closePanel = useCallback(() => useUi.setState({ sidePanelOver: false }), []);
  const { editor } = useSettings();
  const known = useVault((state) => state.notes.has(path));
  const title = useRef<HTMLTextAreaElement>(null);
  const ready = phase === 'ready';
  const [adding, setAdding] = useState(false);
  useEffect(() => setAdding(false), [session]);
  const rename = useCallback(() => title.current?.select(), []);
  const addProperty = useCallback(() => setAdding(true), []);
  useNoteCommands(session, path, rename, addProperty);

  // Opening a note puts the cursor in it, so the founder can type at once. A brand-new one starts with its name.
  const opened = useRef<Session | null>(null);
  useEffect(() => {
    if (!ready || opened.current === session) return;
    const first = opened.current === null && document.activeElement === document.body;
    opened.current = session;
    // Somebody who asked Atlas for the note goes on talking to it.
    if (first || document.activeElement?.closest('[role=tablist], [role=dialog]')) return;
    // A note needs a moment to open. Someone who does something else meanwhile keeps the focus there.
    if ((hasActed() || !hasMoved()) && document.activeElement !== document.body) return;
    if (isNew(session.path) && !session.text.trim()) title.current?.focus();
    else if (matchMedia('(pointer: fine)').matches) session.view?.focus();
  }, [ready, session]);

  // Back from reading by keyboard, the cursor is where it was.
  const wasReading = useRef(reading);
  useEffect(() => {
    const back = wasReading.current && !reading;
    wasReading.current = reading;
    if (!back) return;
    // The editor is on the page a frame later.
    const frame = requestAnimationFrame(() => document.activeElement === document.body && session.view?.focus());
    return () => cancelAnimationFrame(frame);
  }, [reading, session]);

  // A panel over the text would hide the note someone just chose in it.
  useEffect(() => closePanel, [path, closePanel]);

  return (
    <div className={css.body}>
      <div className={css.note} id="note" data-saves role="tabpanel" aria-label={titleOf(path)}>
        <Header session={session} path={path} panelOpen={panelOpen} onPanel={toggleSidePanel} onRename={rename} onProperty={addProperty} />
        <div data-scroller className={css.scroll}>
          <div data-bars className={css.bars} />
          {phase === 'loading' && (
            <div className={cx(css.column, css.waiting)}>
              <Skeleton lines={6} label="Opening the note" />
            </div>
          )}
          {phase === 'failed' && (
            <div className={css.column}>
              {known ? (
                <Problem action={<Button onClick={() => session.load()}>Try again</Button>}>{problem}</Problem>
              ) : (
                <Missing path={path} />
              )}
            </div>
          )}
          {ready && status.kind === 'conflict' && <Conflict session={session} path={path} mine={status.mine} theirs={status.theirs} />}
          {ready && status.kind !== 'conflict' && (
            <div className={cx(css.column, editor.wide && css.wide)}>
              <Trouble session={session} path={path} />
              {!adding && <FirstProperty session={session} onAdd={addProperty} />}
              <Title path={path} field={title} onLeave={() => session.view?.focus()} />
              <Properties key={`properties ${path}`} session={session} path={path} adding={adding} onAdding={setAdding} />
              {reading ? <Reading session={session} /> : <Editor session={session} />}
            </div>
          )}
        </div>
      </div>
      {panelOpen && known && <SidePanel session={session} path={path} over={over} onClose={closePanel} />}
    </div>
  );
}

/** Says when text is not on disk, and what can be done about it. */
function Trouble({ session, path }: { session: Session; path: NotePath }) {
  const status = useInfo(session, (info) => info.status);
  if (status.kind === 'failed') {
    return (
      <div className={css.trouble}>
        <Problem action={<Button onClick={() => session.flush()}>Try again</Button>}>Not saved: {status.reason} Your text is safe in this browser meanwhile.</Problem>
      </div>
    );
  }
  if (status.kind === 'gone') {
    return (
      <div className={css.trouble}>
        <Problem
          action={
            <>
              <Button onClick={() => attempt(() => session.decide('mine'))}>Put it back</Button>
              <Button onClick={() => closeTab(path)}>Close the tab</Button>
            </>
          }
        >
          This note was moved or deleted outside Atlas. The text below is not on disk any more.
        </Problem>
      </div>
    );
  }
  return null;
}

/** The address points to a note that does not exist. */
function Missing({ path }: { path: NotePath }) {
  const title = titleOf(path);
  const other = useGraph().resolve(title);
  return (
    <Empty
      title={`There is no note called "${title}"${dirname(path) ? ` in ${dirname(path)}` : ''}`}
      actions={
        <>
          <Button variant="primary" onClick={() => createNote(dirname(path), title)}>
            Create it
          </Button>
          {other && <Button onClick={() => openNote(other, { replace: true })}>Open the one in {dirname(other) || 'the top folder'}</Button>}
          <Button
            onClick={() => {
              closeTab(path);
              if (history.length > 1) history.back();
            }}
          >
            Go back
          </Button>
        </>
      }
    >
      It may have been moved, renamed or deleted.
    </Empty>
  );
}
