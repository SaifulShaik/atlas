import { CalendarDays, PencilLine, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { NotePath } from '../../../../shared/types.ts';
import { fromDay, isDay, parseDay } from '../../../../shared/dates.ts';
import { titleOf } from '../../../../shared/paths.ts';
import { toHref } from '../../../app/router.ts';
import { today } from '../../../lib/time.ts';
import { useGraph, useVault } from '../../../store/vault.ts';
import { Button, Check, IconButton } from '../../../ui/index.ts';
import { follow, linkData } from '../links.ts';
import css from './properties.module.css';
import type { Kind, Value } from '../../../../shared/properties.ts';

interface FieldProps {
  name: string;
  value: Value;
  path: NotePath;
  onChange: (value: Value) => void;
}

/** Shows a value and lets people change it, in the way that fits its kind. */
export function ValueField({ kind, onText, ...props }: FieldProps & { kind: Kind; onText: () => void }) {
  const { name, value, onChange } = props;
  switch (kind) {
    case 'checkbox':
      return (
        <div className={css.value}>
          <Check label={name} checked={value === true} onChange={(event) => onChange(event.target.checked)} />
        </div>
      );
    case 'list':
      return <ListField {...props} />;
    case 'date':
      return <DateField {...props} />;
    case 'other':
      return (
        <div className={css.value}>
          <span className="truncate">{String(value).replace(/\s*\n\s*/g, ', ')}</span>
          <Button size="small" variant="quiet" onClick={onText}>
            Edit as text
          </Button>
        </div>
      );
    default:
      return <TextValue {...props} number={kind === 'number'} />;
  }
}

/** Values that other notes have for this name. */
function useKnownValues(name: string, wanted: boolean): string[] {
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => {
    if (!wanted) return;
    const found = new Set<string>();
    for (const { props, tags } of useVault.getState().notes.values()) {
      if (/^tags?$/i.test(name)) for (const tag of tags) found.add(tag);
      for (const one of [props[name]].flat()) if (typeof one === 'string' && one && !one.includes('\n')) found.add(one);
    }
    setKnown([...found].sort((a, b) => a.localeCompare(b)).slice(0, 60));
  }, [name, wanted]);
  return known;
}

/** Enter keeps the change, Escape brings the old value back. */
const keysFor =
  (keep: () => void, cancel: () => void) =>
  (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      keep();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      cancel();
    }
  };

const LINK = /\[\[([^[\]|#]+)(?:#([^[\]|]+))?(?:\|([^[\]]+))?\]\]|https?:\/\/\S+/g;

function TextValue({ name, value, path, onChange, number }: FieldProps & { number: boolean }) {
  const saved = value === null ? '' : String(value);
  const [text, setText] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const known = useKnownValues(name, editing && !number);
  useEffect(() => setText(saved), [saved]);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);

  const keep = (): void => {
    const next = text.trim();
    if (number && next && !Number.isFinite(Number(next))) return setProblem(true);
    setEditing(false);
    if (next !== saved.trim()) onChange(next === '' ? null : number ? Number(next) : next);
  };
  const cancel = (): void => {
    setText(saved);
    setProblem(false);
  };

  if (!editing && !number && saved.search(LINK) >= 0) return <LinkedText text={saved} name={name} path={path} onEdit={() => setEditing(true)} />;
  const fits = known.filter((one) => one !== text && one.toLowerCase().includes(text === saved ? '' : text.trim().toLowerCase())).slice(0, 6);
  return (
    <div className={css.value}>
      <textarea
        ref={field}
        rows={1}
        className={css.input}
        value={text}
        placeholder="Empty"
        aria-label={name}
        aria-invalid={problem}
        aria-describedby={problem ? `${id}-problem` : undefined}
        inputMode={number ? 'decimal' : undefined}
        spellCheck={false}
        onFocus={() => setEditing(true)}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(false);
        }}
        onKeyDown={keysFor(keep, cancel)}
        onBlur={keep}
      />
      {problem && (
        <p id={`${id}-problem`} role="alert" className={css.problem}>
          Write a number, or make this property a text.
        </p>
      )}
      {editing && fits.length > 0 && (
        <div className={css.known} role="group" aria-label={`Values other notes have for ${name}`}>
          {fits.map((one) => (
            <button
              key={one}
              type="button"
              // Keeps the field from saving half a word first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setText(one);
                setEditing(false);
                onChange(one);
              }}
            >
              {one}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A value with links in it. The links open; the rest of the field is for editing. */
function LinkedText({ text, name, path, onEdit }: { text: string; name: string; path: NotePath; onEdit: () => void }) {
  // Links look different once their note exists.
  useGraph();
  const parts: (string | { label: string; data: Record<string, string> })[] = [];
  let end = 0;
  for (const match of text.matchAll(LINK)) {
    const [all, target, heading, label] = match;
    parts.push(text.slice(end, match.index));
    if (target === undefined) parts.push({ label: all.replace(/^https?:\/\/(?:www\.)?/, ''), data: { 'data-web': all } });
    else parts.push({ label: label ?? titleOf(target.trim()), data: linkData(target.trim(), heading ?? null, path) });
    end = match.index + all.length;
  }
  parts.push(text.slice(end));
  const open = (event: MouseEvent<HTMLAnchorElement>, newTab: boolean): void => {
    event.stopPropagation();
    if (follow(event.currentTarget.dataset, path, newTab)) event.preventDefault();
  };
  return (
    <div className={css.value} onClick={onEdit}>
      <span className={css.linked}>
        {parts.map((part, i) =>
          typeof part === 'string' ? (
            part
          ) : (
            <a
              key={i}
              href={part.data['data-web'] ?? toHref({ view: 'note', path: part.data['data-note'] ?? `${part.label}.md` })}
              rel="noopener noreferrer"
              {...part.data}
              onClick={(event) => open(event, event.metaKey || event.ctrlKey)}
              onAuxClick={(event) => event.button === 1 && open(event, true)}
            >
              {part.label}
            </a>
          ),
        )}
      </span>
      <IconButton label={`Change ${name}`} icon={PencilLine} size="small" className={css.quiet} onClick={onEdit} />
    </div>
  );
}

const readable = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function DateField({ name, value, onChange }: FieldProps) {
  const saved = typeof value === 'string' ? value : '';
  /** Null while the field is not in use: then the day is shown the way people say it. */
  const [text, setText] = useState<string | null>(null);
  const active = text !== null;
  const field = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const id = useId();
  // The other way to write the day appears on entering, so select it: typing then replaces it.
  useLayoutEffect(() => {
    if (!active) return;
    const input = field.current!;
    const { value: before } = input;
    input.select();
    // A click puts the cursor somewhere after that.
    const frame = requestAnimationFrame(() => input.value === before && input.select());
    return () => cancelAnimationFrame(frame);
  }, [active]);
  const keep = (leaving: boolean): void => {
    if (text === null) return;
    const day = text.trim() ? parseDay(text, today()) : null;
    if (text.trim() && !day) return setProblem(true);
    setText(leaving ? null : (day ?? ''));
    if (day !== (saved || null)) onChange(day);
  };
  return (
    <div className={css.value}>
      <input
        ref={field}
        className={css.input}
        value={text ?? (isDay(saved) ? readable.format(fromDay(saved)) : saved)}
        placeholder="No date"
        aria-label={name}
        aria-invalid={problem}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onFocus={() => setText((now) => now ?? saved)}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(false);
        }}
        onKeyDown={keysFor(() => keep(false), () => {
          setText(saved);
          setProblem(false);
        })}
        onBlur={() => keep(true)}
      />
      <span className={css.picker}>
        <input ref={picker} type="date" tabIndex={-1} aria-hidden value={isDay(saved) ? saved : ''} onChange={(event) => onChange(event.target.value || null)} />
        <IconButton label={`Pick a day for ${name}`} icon={CalendarDays} size="small" className={css.quiet} onClick={() => picker.current?.showPicker()} />
      </span>
      {problem && (
        <p id={`${id}-problem`} role="alert" className={css.problem}>
          Write a day such as 2027-01-31, friday or in 3 days.
        </p>
      )}
    </div>
  );
}

function ListField({ name, value, path, onChange }: FieldProps) {
  const items = Array.isArray(value) ? value : [];
  const [text, setText] = useState('');
  const [active, setActive] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const known = useKnownValues(name, active);
  const isTags = /^tags?$/i.test(name);
  const tidy = (item: string): string => (isTags ? item.trim().replace(/^#/, '').replace(/\s+/g, '-') : item.trim());
  const add = (): void => {
    const fresh = text.split(',').map(tidy).filter((item) => item && !items.includes(item));
    setText('');
    if (fresh.length) onChange([...items, ...new Set(fresh)]);
  };
  return (
    <div className={css.value}>
      {items.length > 0 && (
        <ul className={css.items} aria-label={name}>
          {items.map((item, i) => (
            <li key={`${i}:${item}`}>
              {isTags ? (
                <button type="button" className={css.tag} aria-label={`Search for the tag ${item}`} onClick={() => follow({ tag: item }, path, false)}>
                  {item}
                </button>
              ) : (
                <span>{item.replace(/^\[\[(.*)\]\]$/, '$1')}</span>
              )}
              <button
                type="button"
                className={css.remove}
                aria-label={`Remove ${item}`}
                onClick={() => {
                  onChange(items.toSpliced(i, 1));
                  field.current?.focus();
                }}
              >
                <X size={12} strokeWidth={2} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={field}
        className={css.input}
        value={text}
        list={active ? id : undefined}
        placeholder={items.length ? 'Add' : 'Empty'}
        aria-label={`Add to ${name}`}
        onFocus={() => setActive(true)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === ',' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            add();
          } else if (event.key === 'Backspace' && !text && items.length) onChange(items.slice(0, -1));
          else keysFor(add, () => setText(''))(event);
        }}
        onBlur={() => {
          setActive(false);
          add();
        }}
      />
      <datalist id={id}>
        {known
          .filter((one) => !items.includes(one))
          .map((one) => (
            <option key={one} value={one} />
          ))}
      </datalist>
    </div>
  );
}
