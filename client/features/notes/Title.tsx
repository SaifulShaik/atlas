import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { dirname, join, titleOf, titleProblem } from '../../../shared/paths.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { moveNote, renameNote } from '../../store/actions.ts';
import { useVault } from '../../store/vault.ts';
import css from './title.module.css';

/** A note that nobody has named yet. */
export const isNew = (path: NotePath): boolean => /^Untitled(?: \d+)?$/.test(titleOf(path));

/** Files that differ only in upper and lower case are the same file on most computers. */
function takenBy(path: NotePath, title: string): boolean {
  const wanted = join(dirname(path), `${title}.md`).toLowerCase();
  if (wanted === path.toLowerCase()) return false;
  for (const other of useVault.getState().notes.keys()) if (other.toLowerCase() === wanted) return true;
  return false;
}

const problemWith = (path: NotePath, title: string): string | null => titleProblem(title) ?? (takenBy(path, title.trim()) ? 'This folder already has a note with that name.' : null);

interface TitleProps {
  path: NotePath;
  /** Lets other parts put the cursor in the title. */
  field: RefObject<HTMLTextAreaElement | null>;
  /** Moves the cursor into the text. */
  onLeave: () => void;
}

/** The name of the note. Changing it renames the file, and links follow. */
export function Title({ path, field, onLeave }: TitleProps) {
  const [text, setText] = useState(() => titleOf(path));
  const [touched, setTouched] = useState(false);
  const cancelled = useRef(false);
  const problem = touched ? problemWith(path, text) : null;

  // The name can also change somewhere else: from the menu, or in another app.
  useLayoutEffect(() => {
    setText(titleOf(path));
    setTouched(false);
  }, [path]);

  useEffect(() => {
    const show = (): void => {
      // The brand-new name is only a placeholder, so typing replaces it.
      if (isNew(path)) field.current?.select();
    };
    const element = field.current;
    element?.addEventListener('focus', show);
    return () => element?.removeEventListener('focus', show);
  }, [path, field]);

  const reset = (): void => {
    setText(titleOf(path));
    setTouched(false);
  };

  const rename = async (): Promise<void> => {
    const title = text.trim();
    if (title === titleOf(path)) return reset();
    if (problemWith(path, text)) return;
    setTouched(false);
    // Naming a new note is no news. Renaming one that others know about is.
    const done = isNew(path) ? await moveNote(path, join(dirname(path), `${title}.md`), { quiet: true }) : await renameNote(path, title);
    if (!done) setText(titleOf(path));
  };

  return (
    <div className={css.title}>
      <h1 data-text={`${text}\u200b`}>
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label="Name of the note"
          aria-invalid={!!problem}
          aria-describedby={problem ? 'title-problem' : undefined}
          spellCheck={false}
          enterKeyHint="done"
          readOnly={ON_PHONE}
          onChange={(event) => {
            setText(event.target.value.replace(/\s*\n\s*/g, ' '));
            setTouched(true);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            if (event.key === 'Enter') {
              event.preventDefault();
              if (!problemWith(path, text)) onLeave();
              else setTouched(true);
            } else if (event.key === 'Escape') {
              event.stopPropagation();
              cancelled.current = true;
              reset();
              onLeave();
            } else if (event.key === 'ArrowDown' && selectionStart === selectionEnd && selectionEnd === value.length) {
              event.preventDefault();
              onLeave();
            }
          }}
          onBlur={() => {
            if (!cancelled.current) void rename();
            cancelled.current = false;
          }}
        />
      </h1>
      {problem && (
        <p id="title-problem" className={css.problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
