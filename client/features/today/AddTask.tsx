import { Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { makeFinder } from '../../../shared/fuzzy.ts';
import { titleOf } from '../../../shared/paths.ts';
import { readTask } from '../../../shared/tidy.ts';
import type { NotePath } from '../../../shared/types.ts';
import { messageOf } from '../../lib/api.ts';
import { dueLabel } from '../../lib/time.ts';
import { addTasks, placeName, tell } from '../../store/tidy.ts';
import { isTemplate, useRecentNotes, useSettings } from '../../store/vault.ts';
import { AreaDot, Button, useCombobox } from '../../ui/index.ts';
import css from './today.module.css';

/** The start of a link that is still being typed: "call Ana [[Acm". */
const OPEN_LINK = /\[\[([^\][]*)$/;

/** One line that becomes a task. A day in the words becomes its date, and "[[" picks the note it goes to. */
export function AddTask({ now }: { now: string }) {
  const settings = useSettings();
  const recent = useRecentNotes();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [into, setInto] = useState<NotePath | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const query = OPEN_LINK.exec(text)?.[1] ?? null;
  const choices = useMemo(() => recent.filter((note) => !isTemplate(note.path, settings)), [recent, settings]);
  const find = useMemo(() => makeFinder(choices, ({ title, aliases, folder, modified }) => ({ name: title, also: aliases, place: folder, time: modified })), [choices]);
  const notes = useMemo(() => (query === null ? [] : query.trim() ? find(query, 7).map(({ item }) => item) : choices.slice(0, 7)), [query, find, choices]);
  const box = useCombobox({
    keys: notes.map(({ path }) => path),
    query: query ?? '',
    onPick: (path) => {
      setInto(path);
      setText((old) => old.replace(OPEN_LINK, '').trimEnd());
      field.current?.focus();
    },
  });

  const task = readTask(text.replace(OPEN_LINK, ''), now);
  const save = async (): Promise<void> => {
    if (!task.text || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await addTasks([task], into);
      setText('');
      setInto(null);
      void tell(Promise.resolve(done));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  };

  const picking = query !== null && notes.length > 0;
  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={css.field}>
        <Plus size={16} strokeWidth={1.75} aria-hidden />
        <input
          ref={field}
          aria-label="Add a task"
          placeholder="Add a task, such as: send the invoice tomorrow"
          value={text}
          onChange={(event) => setText(event.target.value)}
          {...(picking ? box.input : { autoComplete: 'off' })}
        />
        {text.trim() && !picking && (
          <Button size="small" type="submit" busy={busy}>
            Add
          </Button>
        )}
      </div>
      {picking && (
        <div role="listbox" id={box.listId} aria-label="Notes" className={css.notes}>
          {notes.map((note) => (
            <div key={note.path} {...box.option(note.path)} className={css.option}>
              <AreaDot id={note.area} />
              <span className="truncate">{note.title}</span>
              <span className={css.around}>{placeName(note.folder)}</span>
            </div>
          ))}
        </div>
      )}
      <p className={css.understood} aria-live="polite">
        {problem ??
          (task.text && (
            <>
              {task.due ? `Due ${dueLabel(task.due, now)}` : 'No date'}, in{' '}
              {into ? (
                <button type="button" onClick={() => (setInto(null), field.current?.focus())} title="Use today's note instead">
                  {titleOf(into)}
                </button>
              ) : (
                "today's note"
              )}
              {!into && <span className={css.tipText}>. Type [[ to choose another note</span>}
            </>
          ))}
      </p>
    </form>
  );
}
