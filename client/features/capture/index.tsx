import { CalendarDays, ChevronDown, FileUp, FolderUp, Inbox, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { dateTasks, embed, isTaskLine, readTask, readThought, splitThoughts, type NewTask } from '../../../shared/tidy.ts';
import { api, messageOf } from '../../lib/api.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { load, store } from '../../lib/storage.ts';
import { dueLabel } from '../../lib/time.ts';
import { useToday } from '../../lib/useToday.ts';
import { plural } from '../../lib/words.ts';
import { matchesKeys } from '../../lib/keys.ts';
import { addTasks, placeName, saveApart, saveThoughts, tell, tidyIndexOf, type Done } from '../../store/tidy.ts';
import { useUi } from '../../store/ui.ts';
import { useNotes, useSettings, useVault } from '../../store/vault.ts';
import { AreaDot, Button, Dialog, IconButton, Kbd, Menu, Problem, Switch, type MenuEntry } from '../../ui/index.ts';
import css from './capture.module.css';
import { bringIn, fromDrop, fromInput, hasFolders, sortFiles, type Picked, type Pile } from './files.ts';

const close = (): void => useUi.setState({ capture: null });
const DRAFT = 'capture-draft';
/** What is left of "- [ ] " when a list was taken apart. */
const BOX = /^(?:[-*+] )?\[ \]\s/;

/** A thought that waits from last time stays above a new one. */
const firstText = (text: string): string => [load(DRAFT, ''), text].filter(Boolean).join('\n\n');

export default function Capture() {
  const start = useUi((state) => state.capture);
  const { name, kind, demo } = useVault((state) => state.info);
  const settings = useSettings();
  const { folders, areas } = settings;
  const notes = useNotes();
  const now = useToday();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => firstText(start?.text ?? ''));
  const [folder, setFolder] = useState<string | null>(start?.folder ?? null);
  const [asTask, setAsTask] = useState(false);
  const [split, setSplit] = useState(false);
  const [pile, setPile] = useState<Pile | null>(null);
  const [keepFolders, setKeepFolders] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => store(DRAFT, text), [text]);
  // The caret starts at the end, also when an old draft is there.
  useEffect(() => field.current?.setSelectionRange(text.length, text.length), []);

  const written = useDeferredValue(text);
  const parts = useMemo(() => splitThoughts(written).filter((part) => part.trim()), [written]);
  const many = parts.length > 1 && !asTask;
  const apart = many && split;
  /** Tasks among the thoughts stay tasks. */
  const [todo, thoughts] = useMemo(() => [parts.filter((part) => BOX.test(part)), parts.filter((part) => !BOX.test(part))], [parts]);
  const onlyTasks = asTask || (!!written.trim() && written.trim().split('\n').every((line) => isTaskLine(line)));
  const tasks = useMemo(() => (onlyTasks ? written.split('\n').filter((line) => line.trim()).map((line) => readTask(line, now)) : []), [onlyTasks, written, now]);

  const quiet = written.trim().length < 8 || onlyTasks || apart || !!folder || !!pile;
  const idea = useMemo(() => (quiet ? null : (tidyIndexOf(useVault.getState()).places({ title: readThought(written).title, text: written })[0] ?? null)), [quiet, written, notes, settings]);
  const place = folder ?? folders.inbox;
  const placeLabel = place === folders.inbox ? 'Inbox' : placeName(place);

  const finish = async (work: Promise<Done>, clear = true): Promise<void> => {
    setProblem(null);
    try {
      const done = await work;
      if (clear) store(DRAFT, '');
      close();
      void tell(Promise.resolve(done));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const save = (): void => {
    if (busy !== null) return;
    if (pile) {
      setBusy('Adding…');
      void finish(bringIn(pile, place, keepFolders, (done, all) => setBusy(`Adding ${done} of ${all}`)), !text.trim());
      return;
    }
    if (!text.trim()) {
      field.current?.focus();
      return;
    }
    setBusy('Saving…');
    if (onlyTasks) void finish(addTasks(text.split('\n').filter((line) => line.trim()).map((line) => readTask(line, now))));
    else if (apart) void finish(saveApart(thoughts.map((part) => dateTasks(part, now)), todo.map((part) => readTask(part, now)), place));
    else void finish(saveThoughts([dateTasks(text, now)], place));
  };

  /** Pictures join the text that is being written. Notes and folders are brought in on their own. */
  const take = async (picked: Picked[]): Promise<void> => {
    const found = sortFiles(picked);
    const { notes, shown, other } = found;
    if (!notes.length && !shown.length) {
      setProblem(other.length ? `${other.length === 1 ? `"${other[0]}" is` : 'These files are'} not something a note can show. Add notes, pictures or documents.` : 'There is nothing to add in there.');
      return;
    }
    setProblem(null);
    if (notes.length || hasFolders(found)) {
      setPile(found);
      return;
    }
    setBusy(shown.length === 1 ? 'Adding the file' : 'Adding the files');
    try {
      const paths: string[] = [];
      for (const { file } of shown) paths.push((await api.upload(file)).path);
      const at = field.current?.selectionEnd ?? text.length;
      setText((old) => `${old.slice(0, at)}${at && old[at - 1] !== '\n' ? '\n' : ''}${paths.map(embed).join('\n')}\n${old.slice(at)}`);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
      field.current?.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (matchesKeys(event.nativeEvent, 'mod+enter')) {
      event.preventDefault();
      save();
    } else if (event.key === 'Tab' && !event.shiftKey && idea && event.target === field.current) {
      // Tab takes the suggestion once. After that it moves on as usual.
      event.preventDefault();
      setFolder(idea.folder);
    }
  };
  const onPaste = (event: ClipboardEvent): void => {
    if (!event.clipboardData.files.length || event.clipboardData.getData('text/plain')) return;
    event.preventDefault();
    void take(fromInput(event.clipboardData.files));
  };
  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    void fromDrop(event.dataTransfer).then(take, () => setProblem('These files could not be read. Try adding them again.'));
  };

  const places: MenuEntry[] = [
    { label: 'Inbox', icon: Inbox, checked: place === folders.inbox, run: () => setFolder(null) },
    '-',
    ...areas.map((area) => ({ label: area.name, leading: <AreaDot id={area.id} />, checked: place === area.folder, run: () => setFolder(area.folder) })),
  ];
  const area = areas.find((one) => place === one.folder || place.startsWith(`${one.folder}/`));
  const pieces = [plural(thoughts.length, 'note'), ...(todo.length ? [plural(todo.length, 'task')] : [])].join(' and ');
  const count = pile ? pile.notes.length + pile.shown.length : 0;
  const action = pile ? `Add ${plural(count, 'file')}` : onlyTasks ? (tasks.length > 1 ? `Add ${tasks.length} tasks` : 'Add the task') : apart ? `Save ${pieces}` : place === folders.inbox ? 'Save' : `Save to ${placeLabel}`;

  return (
    <Dialog label="Capture a thought" onClose={close} wide high className={cx(css.window, over && css.over)}>
      <div
        className={css.inside}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDrop={onDrop}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node | null) || setOver(false)}
      >
        {pile ? (
          <PileView pile={pile} keepFolders={keepFolders} onKeepFolders={setKeepFolders} onCancel={() => setPile(null)} />
        ) : (
          <textarea ref={field} className={css.text} aria-label="Your thought" placeholder="What is on your mind?" rows={4} value={text} autoFocus onChange={(event) => setText(event.target.value)} />
        )}

        <div className={css.hints} aria-live="polite">
          {!pile && tasks.length > 0 && (
            <ul className={css.pieces} aria-label="What will be added">
              {tasks.slice(0, 8).map((task, i) => (
                <li key={i}>
                  <TaskPiece task={task} now={now} />
                </li>
              ))}
              {tasks.length > 8 && <li className={css.more}>and {tasks.length - 8} more</li>}
            </ul>
          )}
          {!pile && many && (
            <div className={css.split}>
              <Switch label={`Save as ${pieces}`} hint={split ? undefined : 'This looks like several thoughts.'} checked={split} onChange={setSplit} />
              {split && (
                <ol className={css.pieces} aria-label="The notes">
                  {parts.slice(0, 8).map((part, i) => (
                    <li key={i}>{BOX.test(part) ? <TaskPiece task={readTask(part, now)} now={now} /> : <span className="truncate">{readThought(part).title}</span>}</li>
                  ))}
                  {parts.length > 8 && <li className={css.more}>and {parts.length - 8} more</li>}
                </ol>
              )}
            </div>
          )}
          {idea && (
            <button type="button" className={css.idea} onClick={() => (setFolder(idea.folder), field.current?.focus())}>
              <AreaDot id={idea.area} />
              <span>
                Looks like <strong>{placeName(idea.folder)}</strong>
              </span>
              <span className={cx(css.why, 'truncate')}>{idea.reason}</span>
              <kbd className={css.tab}>Tab</kbd>
            </button>
          )}
        </div>
        {problem && <Problem>{problem}</Problem>}

        <p className={css.where}>
          Saves to <strong>{name}</strong>, {demo ? 'a sample company' : kind === 'personal' ? 'your personal workspace' : 'your business workspace'}.
        </p>
        <div className={css.foot}>
          {onlyTasks && !pile ? (
            <span className={css.today}>
              <CalendarDays size={16} strokeWidth={1.75} aria-hidden /> Today's note
            </span>
          ) : (
            <Menu label="Where to keep it" entries={places}>
              <button type="button" className={css.place} aria-label={`Keep it in ${placeLabel}`}>
                {area ? <AreaDot id={area.id} /> : <Inbox size={16} strokeWidth={1.75} aria-hidden />}
                <span className="truncate">{placeLabel}</span>
                <ChevronDown size={14} strokeWidth={1.75} aria-hidden />
              </button>
            </Menu>
          )}
          {!pile && (
            <label className={css.asTask}>
              <input type="checkbox" checked={onlyTasks} disabled={onlyTasks && !asTask} onChange={(event) => setAsTask(event.target.checked)} /> Make it a task
            </label>
          )}
          <span className={css.gap} />
          {!pile && !ON_PHONE && (
            <>
              <FileButton label="Add files" icon={FileUp} onPick={take} />
              <FileButton label="Add a folder" icon={FolderUp} folder onPick={take} />
            </>
          )}
          <Button variant="primary" className={css.save} busy={busy !== null} onClick={save}>
            {busy ?? action}
            {busy === null && <Kbd keys="mod+enter" />}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const TaskPiece = ({ task, now }: { task: NewTask; now: string }) => (
  <>
    <span className={css.box} aria-hidden />
    <span className="truncate">{task.text}</span>
    <span className={css.when}>{task.due ? dueLabel(task.due, now) : 'no date'}</span>
  </>
);

function PileView({ pile, keepFolders, onKeepFolders, onCancel }: { pile: Pile; keepFolders: boolean; onKeepFolders: (keep: boolean) => void; onCancel: () => void }) {
  const { notes, shown, other } = pile;
  const all = [...notes, ...shown];
  return (
    <div className={css.pile}>
      <div className={css.pileHead}>
        <h2>{[notes.length && plural(notes.length, 'note'), shown.length && plural(shown.length, 'picture or document', 'pictures and documents')].filter(Boolean).join(', ')}</h2>
        <IconButton label="Do not add these files" icon={X} size="small" autoFocus onClick={onCancel} />
      </div>
      <ul className={css.pieces} aria-label="Files to add">
        {all.slice(0, 6).map(({ path }) => (
          <li key={path}>
            <span className="truncate">{path}</span>
          </li>
        ))}
        {all.length > 6 && <li className={css.more}>and {(all.length - 6).toLocaleString('en-GB')} more</li>}
      </ul>
      {hasFolders(pile) && <Switch label="Keep the folders" hint="Without this, all notes land in one place, ready to sort." checked={keepFolders} onChange={onKeepFolders} />}
      {other.length > 0 && <p className={css.more}>{plural(other.length, 'other file')} will be left out, such as "{other[0]}".</p>}
    </div>
  );
}

function FileButton({ label, icon, folder, onPick }: { label: string; icon: typeof FileUp; folder?: boolean; onPick: (picked: Picked[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton label={label} icon={icon} tipSide="top" onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label={label}
        {...(folder ? { webkitdirectory: '' } : {})}
        onChange={({ target }) => {
          const picked = fromInput(target.files!);
          target.value = '';
          if (picked.length) void onPick(picked);
        }}
      />
    </>
  );
}
