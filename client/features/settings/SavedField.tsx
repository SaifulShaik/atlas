import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { TextArea, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

const PAUSE = 900;
const SAVED_FOR = 2500;

interface SavedFieldProps {
  label: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  value: string;
  /** Why a text cannot be used, or null. */
  check?: (value: string) => string | null;
  /** Resolves to what went wrong, or null. */
  save: (value: string) => Promise<string | null>;
  /** Also saves after a pause while someone types. Not for names of folders, which would be renamed letter by letter. */
  whileTyping?: boolean;
  /** Grows with a text that needs more than one line. */
  grows?: boolean;
  placeholder?: string;
  maxLength?: number;
  className?: string;
}

/** A text that saves itself when someone leaves it. Enter saves too, Escape takes the text back. */
export function SavedField({ value, check, save, whileTyping, grows, ...field }: SavedFieldProps) {
  /** What is typed but not saved yet. */
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const pending = useRef<() => void>(() => {});

  const commit = async (): Promise<void> => {
    if (draft === null) return;
    const text = draft.trim();
    const problem = text === value ? null : (check?.(text) ?? null);
    setError(problem);
    if (problem) return;
    if (text !== value) {
      const failed = await save(text);
      setError(failed);
      if (failed) return;
      setSaved(true);
    }
    // More may have been typed while this was on its way.
    setDraft((now) => (now === draft ? null : now));
  };

  useEffect(() => {
    if (!whileTyping || draft === null || check?.(draft.trim())) return;
    const timer = setTimeout(() => void commit(), PAUSE);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), SAVED_FOR);
    return () => clearTimeout(timer);
  }, [saved]);

  // A shortcut can leave the page while the field still has the focus.
  pending.current = () => {
    if (draft !== null && draft.trim() !== value && !check?.(draft.trim())) void save(draft.trim());
  };
  useEffect(() => () => pending.current(), []);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit();
    }
    if (event.key === 'Escape' && draft !== null) {
      setDraft(null);
      setError(null);
    }
  };
  const input = {
    ...field,
    error,
    value: draft ?? value,
    autoComplete: 'off',
    spellCheck: false,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.target.value.replace(/\s*\n\s*/g, ' '));
      setSaved(false);
      setError(null);
    },
    onBlur: () => void commit(),
    onKeyDown,
  };
  return (
    <div className={css.saved}>
      {grows ? <TextArea rows={1} {...input} /> : <TextField {...input} />}
      <span role="status">{saved && 'Saved'}</span>
    </div>
  );
}
