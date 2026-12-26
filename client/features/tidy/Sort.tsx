import { ChevronRight, CornerDownRight, FolderSearch, ListTodo, Merge, Trash2, Undo2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { inFolder } from '../../../shared/paths.ts';
import { ownText } from '../../../shared/tidy.ts';
import type { Area, NotePath } from '../../../shared/types.ts';
import { messageOf } from '../../lib/api.ts';
import { cx } from '../../lib/cx.ts';
import { isTyping, matchesKeys } from '../../lib/keys.ts';
import { plural } from '../../lib/words.ts';
import { fileNote, mergeNote, noteToTask, placeName, tidyIndexOf, trashQuietly, useLooseEnds, type Done } from '../../store/tidy.ts';
import { openCapture, toast, useUi } from '../../store/ui.ts';
import { inboxNotes, useNotes, useSettings, useVault } from '../../store/vault.ts';
import { useToday } from '../../lib/useToday.ts';
import { A, AreaDot, Button, Empty, Kbd, MenuList, NoteLink, Skeleton, TimeAgo } from '../../ui/index.ts';
import { MoveDialog } from '../explorer/MoveDialog.tsx';
import { readText, useTexts } from '../notes/texts.ts';
import { NotePicker } from './NotePicker.tsx';
import css from './sort.module.css';
import { TaskDialog } from './TaskDialog.tsx';

const Markdown = lazy(() => import('../notes/Markdown.tsx'));

/** The text without a first line that repeats the name. Empty lines take its place, so tasks keep their line numbers. */
function body(title: string, text: string): string {
  const own = ownText(title, text);
  const before = text.slice(0, text.lastIndexOf(own));
  return '\n'.repeat(before.split('\n').length - 1) + own;
}

type Asking = 'task' | 'merge' | 'folder' | null;
interface Step {
  path: NotePath;
  /** Null while the files are still being changed. */
  done: Promise<Done | null>;
}

/** The inbox, one note at a time. */
export function Sort() {
  const settings = useSettings();
  const notes = useNotes();
  const inbox = useMemo(() => inboxNotes(useVault.getState()), [notes, settings]);
  /** Notes that were just handled. They leave at once, while the files follow a moment later. */
  const [gone, setGone] = useState<ReadonlySet<NotePath>>(new Set());
  const [skipped, setSkipped] = useState<ReadonlySet<NotePath>>(new Set());
  const [steps, setSteps] = useState<Step[]>([]);
  const [last, setLast] = useState<Done | null>(null);
  /** A note that came back, or that someone chose, goes first. */
  const [first, setFirst] = useState<NotePath | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [title, setTitle] = useState<{ path: NotePath; text: string } | null>(null);
  /** One change after the other, so an undo never overtakes the change it takes back. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const desk = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLInputElement>(null);

  const waiting = inbox.filter(({ path }) => !gone.has(path) && !skipped.has(path));
  const note = waiting.find(({ path }) => path === first) ?? waiting[0];
  const left = inbox.filter(({ path }) => !gone.has(path)).length;
  const position = steps.length + skipped.size + 1;
  const texts = useTexts(note ? [note.path] : []);
  const text = note ? texts(note.path) : null;
  const written = note && title?.path === note.path ? title.text : (note?.title ?? '');

  // The next notes are read ahead, so they are there at once.
  const ahead = waiting.slice(0, 4).map(({ path }) => path).join('\n');
  useEffect(() => {
    for (const path of ahead ? ahead.split('\n') : []) void readText(path);
  }, [ahead]);

  const index = tidyIndexOf(useVault.getState());
  const question = useMemo(() => note && { title: note.title, text: text ?? note.excerpt, tags: note.tags, path: note.path }, [note, text]);
  const idea = useMemo(() => (question ? (index.places(question)[0] ?? null) : null), [index, question]);

  /** Focus rests on the suggestion, so Enter takes it. Without one it rests on the list, where Enter does nothing. */
  const rest = (): void => desk.current?.querySelector<HTMLElement>(idea ? `[data-area="${CSS.escape(idea.area)}"]` : '[data-places]')?.focus({ preventScroll: true });
  useEffect(() => {
    if (!note || asking || useUi.getState().dialog || document.activeElement === name.current) return;
    rest();
    // On a phone the choices are below the note, so the next note may start out of sight.
    if ((desk.current?.getBoundingClientRect().top ?? 0) < 0) desk.current?.scrollIntoView();
  }, [note?.path, idea?.area, asking]);

  const act = (path: NotePath, work: () => Promise<Done>): void => {
    setAsking(null);
    setFirst(null);
    setGone((old) => new Set(old).add(path));
    const done = line.current.then(work).catch((error: unknown) => {
      // The note comes back with a reason. Nothing was lost.
      setGone((old) => new Set([...old].filter((other) => other !== path)));
      setSteps((old) => old.filter((step) => step.path !== path));
      setFirst(path);
      toast(messageOf(error), { kind: 'error' });
      return null;
    });
    line.current = done;
    setSteps((old) => [...old, { path, done }]);
    void done.then((result) => result && setLast(result));
  };

  const undo = (): void => {
    const step = steps.at(-1);
    if (!step) return;
    setSteps((old) => old.slice(0, -1));
    setLast(null);
    line.current = line.current
      .then(() => step.done)
      .then((done) => done?.undo())
      .then(() => {
        setGone((old) => new Set([...old].filter((other) => other !== step.path)));
        setFirst(step.path);
      })
      .catch((error: unknown) => toast(messageOf(error), { kind: 'error' }));
  };

  const file = (folder: string): void => {
    if (note) act(note.path, () => fileNote(note.path, folder, written));
  };
  const skip = (): void => {
    if (!note) return;
    setFirst(null);
    setSkipped((old) => new Set(old).add(note.path));
  };
  const trash = (): void => {
    if (note) act(note.path, () => trashQuietly(note.path));
  };

  // Keys work anywhere on the page, but never while someone types or a window is open.
  const onKey = useRef<(event: KeyboardEvent) => void>(null);
  onKey.current = (event) => {
    if (event.defaultPrevented || document.querySelector('dialog:modal, [role=menu]') || isTyping(event.target)) return;
    if (matchesKeys(event, 'mod+z')) {
      if (!steps.length) return;
      event.preventDefault();
      undo();
      return;
    }
    if (!note || event.metaKey || event.ctrlKey || event.altKey) return;
    const area = settings.areas[Number(event.key) - 1];
    const action = area && !event.shiftKey ? () => file(idea?.area === area.id ? idea.folder : area.folder) : { s: skip, t: () => setAsking('task'), m: () => setAsking('merge'), e: () => name.current?.focus(), '/': () => setAsking('folder'), Backspace: trash, Delete: trash }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => onKey.current?.(event);
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, []);

  const lastLine = (
    <p className={css.last} role="status">
      {last && (
        <>
          <span className="truncate">{last.message}</span>
          <Button variant="quiet" size="small" icon={Undo2} onClick={undo}>
            Undo
          </Button>
        </>
      )}
    </p>
  );

  if (!note) {
    return (
      <>
        <Finished sorted={steps.length} skipped={left} onAgain={() => setSkipped(new Set())} />
        {lastLine}
      </>
    );
  }

  const similar = asking === 'merge' && question ? index.similar(question).filter(({ score }) => score > 0.08).map(({ path }) => path) : [];
  return (
    <div className={css.desk} ref={desk}>
      <article className={css.note} key={note.path} aria-label={note.title}>
        <p className={css.meta}>
          <span>
            {position} of {steps.length + left}
          </span>
          <span>
            Written <TimeAgo time={note.created} />
          </span>
          <NoteLink path={note.path}>Open the note</NoteLink>
        </p>
        <input
          ref={name}
          className={css.name}
          aria-label="Name of the note"
          value={written}
          onChange={(event) => setTitle({ path: note.path, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            if (event.key === 'Escape') setTitle(null);
            rest();
          }}
        />
        <div className={css.text}>
          {text === null ? (
            <Skeleton lines={3} />
          ) : ownText(note.title, text) ? (
            <Suspense fallback={<Skeleton lines={3} />}>
              <Markdown source={body(note.title, text)} path={note.path} />
            </Suspense>
          ) : (
            <p className={css.nothing}>There is only a name.</p>
          )}
        </div>
      </article>

      <div className={css.side}>
        <Places areas={settings.areas} idea={idea} onFile={file} />
        <div className={css.others}>
          <Action icon={FolderSearch} label="Find a folder" keys="/" onClick={() => setAsking('folder')} />
          <Action icon={ListTodo} label="Turn into a task" keys="t" onClick={() => setAsking('task')} />
          <Action icon={Merge} label="Merge into a note" keys="m" onClick={() => setAsking('merge')} />
          <Action icon={Trash2} label="Move to the trash" keys="backspace" onClick={trash} />
          <Action icon={CornerDownRight} label="Skip for now" keys="s" onClick={skip} />
        </div>
        {lastLine}
      </div>

      {asking === 'task' && <TaskDialog note={note} onClose={() => setAsking(null)} onSave={(task, into) => act(note.path, () => noteToTask(note.path, task, into))} />}
      {asking === 'merge' && (
        <NotePicker
          title={`Merge "${note.title}" into`}
          hint="Its text goes to the end of the note you choose."
          suggested={similar}
          except={note.path}
          onClose={() => setAsking(null)}
          onPick={(into) => act(note.path, () => mergeNote(note.path, into))}
        />
      )}
      {asking === 'folder' && (
        <MoveDialog node={{ id: note.path, kind: 'note', name: written, path: note.path, hue: null, fixed: false, count: 1, children: [] }} onClose={() => setAsking(null)} onMove={file} />
      )}
    </div>
  );
}

const Action = ({ icon: Icon, label, keys, onClick }: { icon: typeof Trash2; label: string; keys: string; onClick: () => void }) => (
  <button type="button" className={css.action} onClick={onClick}>
    <Icon size={16} strokeWidth={1.75} aria-hidden />
    <span>{label}</span>
    <Kbd keys={keys} />
  </button>
);

/** The areas, each with its number key. The suggestion keeps its place, so hands learn where things are. */
function Places({ areas, idea, onFile }: { areas: Area[]; idea: { area: string; folder: string; reason: string } | null; onFile: (folder: string) => void }) {
  const folders = useVault((state) => state.folders);
  const [open, setOpen] = useState<{ area: Area; anchor: DOMRect } | null>(null);
  const inside = (area: Area): string[] => folders.filter((folder) => folder !== area.folder && inFolder(folder, area.folder)).sort((a, b) => a.localeCompare(b));

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-area]');
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-area]')];
    if (event.key === 'ArrowDown') rows[row ? (rows.indexOf(row) + 1) % rows.length : 0]?.focus();
    else if (event.key === 'ArrowUp') rows.at(row ? rows.indexOf(row) - 1 : -1)?.focus();
    else if (event.key === 'ArrowRight') row?.parentElement?.querySelector<HTMLElement>('[aria-haspopup]')?.click();
    else return;
    event.preventDefault();
  };

  return (
    <div className={css.places} role="group" aria-labelledby="places-title" tabIndex={-1} data-places onKeyDown={onKeyDown}>
      <h2 id="places-title">Where does it belong?</h2>
      {areas.map((area, i) => {
        const suggested = idea?.area === area.id ? idea : null;
        const more = inside(area);
        return (
          <div key={area.id} className={cx(css.place, suggested && css.suggested)}>
            <button type="button" className={css.area} data-area={area.id} onClick={() => onFile(suggested?.folder ?? area.folder)}>
              <AreaDot id={area.id} />
              <span className={css.areaName}>
                <span className="truncate">{suggested ? placeName(suggested.folder) : area.name}</span>
                {suggested && <span className={css.reason}>{suggested.reason}</span>}
              </span>
              {suggested && <Kbd keys="enter" />}
              {i < 9 && <Kbd keys={String(i + 1)} />}
            </button>
            {more.length > 0 && (
              <button
                type="button"
                tabIndex={-1}
                className={css.more}
                aria-label={`Folders in ${area.name}`}
                aria-haspopup="menu"
                aria-expanded={open?.area === area}
                onClick={(event) => setOpen({ area, anchor: event.currentTarget.getBoundingClientRect() })}
              >
                <ChevronRight size={15} strokeWidth={1.75} aria-hidden />
              </button>
            )}
          </div>
        );
      })}
      {open && (
        <MenuList
          label={`Folders in ${open.area.name}`}
          anchor={open.anchor}
          side="right"
          onClose={() => setOpen(null)}
          entries={[{ label: open.area.name, leading: <AreaDot id={open.area.id} />, run: () => onFile(open.area.folder) }, '-', ...inside(open.area).map((folder) => ({ label: folder.slice(open.area.folder.length + 1).split('/').join(' / '), run: () => onFile(folder) }))]}
        />
      )}
    </div>
  );
}

function Finished({ sorted, skipped, onAgain }: { sorted: number; skipped: number; onAgain: () => void }) {
  const count = useLooseEnds(useToday())?.count ?? 0;
  if (skipped) {
    return (
      <Empty title={sorted ? `${plural(sorted, 'note')} sorted` : 'Nothing sorted this time'} actions={<Button onClick={onAgain}>Look at {skipped === 1 ? 'it' : 'them'} again</Button>}>
        You skipped {plural(skipped, 'note')}. {skipped === 1 ? 'It stays' : 'They stay'} in the inbox until you know more.
      </Empty>
    );
  }
  return (
    <Empty
      title="The inbox is empty"
      actions={
        <>
          {count > 0 && (
            <A to={{ view: 'tidy', part: 'loose-ends' }} className={css.next}>
              Look at {plural(count, 'loose end')}
            </A>
          )}
          <A to={{ view: 'today' }} className={css.next}>
            See what matters today
          </A>
          {!sorted && <Button onClick={() => openCapture()}>Capture a thought</Button>}
        </>
      }
    >
      {sorted ? (
        `${plural(sorted, 'note')} ${sorted === 1 ? 'has' : 'have'} a place now.`
      ) : (
        <>
          Thoughts you capture wait here until you give them a place. Press <Kbd keys="mod+j" /> in any view to write one down.
        </>
      )}
    </Empty>
  );
}
