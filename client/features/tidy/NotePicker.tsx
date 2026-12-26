import { useMemo, useState } from 'react';
import { makeFinder } from '../../../shared/fuzzy.ts';
import type { NotePath } from '../../../shared/types.ts';
import { placeName } from '../../store/tidy.ts';
import { isTemplate, useNotes, useRecentNotes, useSettings } from '../../store/vault.ts';
import { AreaDot, Dialog, Marked, useCombobox } from '../../ui/index.ts';
import css from './picker.module.css';

interface NotePickerProps {
  title: string;
  /** One line about what happens with the choice. */
  hint?: string;
  /** Shown first, before anything is typed. */
  suggested?: NotePath[];
  except?: NotePath;
  onPick: (path: NotePath) => void;
  onClose: () => void;
}

const MOST = 30;

/** Finds one note by its name. */
export function NotePicker({ title, hint, suggested = [], except, onPick, onClose }: NotePickerProps) {
  const settings = useSettings();
  const notes = useNotes();
  const recent = useRecentNotes();
  const [query, setQuery] = useState('');

  const choices = useMemo(() => {
    const first = suggested.flatMap((path) => notes.get(path) ?? []);
    return [...new Set([...first, ...recent])].filter((note) => note.path !== except && !isTemplate(note.path, settings));
  }, [notes, recent, except, settings]);
  const find = useMemo(() => makeFinder(choices, ({ title: name, aliases, folder, modified }) => ({ name, also: aliases, place: folder, time: modified })), [choices]);
  const shown = useMemo(() => (query.trim() ? find(query, MOST) : choices.slice(0, MOST).map((item) => ({ item, ranges: [] }))), [find, choices, query]);
  const box = useCombobox({ keys: shown.map(({ item }) => item.path), query, onPick });

  return (
    <Dialog label={title} onClose={onClose} high>
      <div className={css.picker}>
        <h2>{title}</h2>
        {hint && <p>{hint}</p>}
        <input className={css.input} aria-label="Find a note" placeholder="Find a note" value={query} autoFocus onChange={(event) => setQuery(event.target.value)} {...box.input} />
        <div role="listbox" id={box.listId} aria-label="Notes" className={css.list}>
          {shown.map(({ item, ranges }) => (
            <div key={item.path} {...box.option(item.path)} className={css.option}>
              <AreaDot id={item.area} />
              <span className="truncate">
                <Marked text={item.title} ranges={ranges} />
              </span>
              <span className={css.around}>{placeName(item.folder)}</span>
            </div>
          ))}
        </div>
        {!shown.length && <p>{query.trim() ? `No note is called "${query.trim()}".` : 'There is no other note yet.'}</p>}
      </div>
    </Dialog>
  );
}
