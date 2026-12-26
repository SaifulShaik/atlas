import { Braces, CalendarDays, ChevronRight, Hash, List, Plus, SquareCheck, TextAlignStart, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { NoteMeta, NotePath } from '../../../../shared/types.ts';
import { load, store } from '../../../lib/storage.ts';
import { today } from '../../../lib/time.ts';
import { askText } from '../../../store/ui.ts';
import { useNotes, useVault } from '../../../store/vault.ts';
import { Button, Menu, Problem, type MenuEntry } from '../../../ui/index.ts';
import { useInfo, type Session } from '../session.ts';
import { addProperty, convert, guessKind, nameProblem, readProperties, removeProperty, renameProperty, setProperty, yamlOf, type Kind, type Property } from '../../../../shared/properties.ts';
import css from './properties.module.css';
import { ValueField } from './ValueField.tsx';

const KINDS: Record<Kind, { label: string; icon: LucideIcon }> = {
  text: { label: 'Text', icon: TextAlignStart },
  list: { label: 'List', icon: List },
  number: { label: 'Number', icon: Hash },
  date: { label: 'Date', icon: CalendarDays },
  checkbox: { label: 'Checkbox', icon: SquareCheck },
  other: { label: 'Several values', icon: Braces },
};
const CHOICES = ['text', 'list', 'number', 'date', 'checkbox'] as const;

/** A name without a value gets the kind it has in other notes. */
function kindElsewhere(name: string, notes: Map<NotePath, NoteMeta>): Kind {
  for (const { props } of notes.values()) if (props[name] != null) return guessKind(name, props[name]);
  return guessKind(name, null);
}

interface PropertiesProps {
  session: Session;
  path: NotePath;
  /** Shows the field for a new name. */
  adding: boolean;
  onAdding: (adding: boolean) => void;
}

/** The properties at the top of the file, as rows of names and values. */
export function Properties({ session, path, adding, onAdding }: PropertiesProps) {
  const front = useInfo(session, (info) => info.front);
  const { list, problem } = useMemo(() => readProperties(front), [front]);
  const [open, setOpen] = useState(() => load('properties-open', true));
  const [asText, setAsText] = useState(false);
  /** What someone chose for a name that has no value yet. */
  const [chosen, setChosen] = useState<Record<string, Kind>>({});
  const fresh = useRef<string | null>(null);
  const box = useRef<HTMLElement>(null);
  const notes = useNotes();

  useEffect(() => {
    if (fresh.current === null) return;
    const row = [...(box.current?.querySelectorAll<HTMLElement>('[data-name]') ?? [])].find((one) => one.dataset.name === fresh.current);
    row?.querySelector<HTMLElement>('input, textarea')?.focus();
    fresh.current = null;
  }, [front]);

  if (problem || asText) return <AsText session={session} front={front} problem={problem} onStart={() => setAsText(true)} onDone={() => setAsText(false)} />;
  if (!list.length && !adding) return null;

  const names = list.map(({ name }) => name);
  const change = (next: string): void => session.setFront(next);
  const kindOf = ({ name, kind, value }: Property): Kind => (value === null ? (chosen[name] ?? kindElsewhere(name, notes)) : kind);
  const add = (name: string): void => {
    fresh.current = name;
    change(addProperty(front, name, kindElsewhere(name, notes) === 'checkbox' ? false : null));
    onAdding(false);
  };
  const menu = (property: Property): MenuEntry[] => {
    const { name, value } = property;
    const now = kindOf(property);
    const kinds = now === 'other' ? [] : CHOICES;
    return [
      ...kinds.map((kind) => ({
        ...KINDS[kind],
        checked: kind === now,
        run: () => {
          setChosen((all) => ({ ...all, [name]: kind }));
          if (kind !== now) change(setProperty(front, name, convert(value, kind, today())));
        },
      })),
      kinds.length > 0 && '-',
      {
        label: 'Rename',
        run: async () => {
          const others = names.filter((other) => other !== name);
          const next = await askText({ title: 'Rename the property', label: 'Name', value: name, confirm: 'Rename', check: (text) => nameProblem(text, others) });
          if (next && next.trim() !== name) change(renameProperty(front, name, next.trim()));
        },
      },
      { label: 'Edit all as text', run: () => setAsText(true) },
      { label: 'Remove', danger: true, run: () => change(removeProperty(front, name)) },
    ];
  };

  return (
    <section ref={box} aria-label="Properties" className={css.properties}>
      {list.length > 0 && (
        <button
          type="button"
          className={css.toggle}
          aria-expanded={open}
          onClick={() => {
            store('properties-open', !open);
            setOpen(!open);
          }}
        >
          Properties
          {!open && <span className="num">{list.length}</span>}
          <ChevronRight size={14} strokeWidth={1.75} aria-hidden />
        </button>
      )}
      {open &&
        list.map((property) => {
          const kind = kindOf(property);
          const { icon: Icon } = KINDS[kind];
          const { name, value } = property;
          return (
            <div key={name} className={css.row} data-name={name}>
              <Menu label={`Change "${name}"`} entries={() => menu(property)}>
                <button type="button" className={css.name} aria-label={`${name}: change the property`}>
                  <Icon size={15} strokeWidth={1.75} aria-hidden />
                  <span className="truncate">{name}</span>
                </button>
              </Menu>
              <ValueField name={name} kind={kind} value={value} path={path} onChange={(next) => change(setProperty(front, name, next))} onText={() => setAsText(true)} />
            </div>
          );
        })}
      {adding ? (
        <NewName taken={names} onAdd={add} onCancel={() => onAdding(false)} />
      ) : (
        open && (
          <button type="button" className={css.add} onClick={() => onAdding(true)}>
            <Plus size={15} strokeWidth={1.75} aria-hidden />
            Add a property
          </button>
        )
      )}
    </section>
  );
}

/** For a note without properties: a button above the name that shows when someone comes near. */
export function FirstProperty({ session, onAdd }: { session: Session; onAdd: () => void }) {
  const front = useInfo(session, (info) => info.front);
  if (front) return null;
  return (
    <div className={css.first}>
      <button type="button" className={css.add} onClick={onAdd}>
        <Plus size={15} strokeWidth={1.75} aria-hidden />
        Add a property
      </button>
    </div>
  );
}

/** Names from other notes, the most used first. */
function knownNames(taken: string[]): string[] {
  const counts = new Map<string, number>();
  for (const { props } of useVault.getState().notes.values()) for (const name of Object.keys(props)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const free = [...counts].filter(([name]) => !taken.includes(name));
  return free.sort((a, b) => b[1] - a[1]).slice(0, 40).map(([name]) => name);
}

function NewName({ taken, onAdd, onCancel }: { taken: string[]; onAdd: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [known] = useState(() => knownNames(taken));
  const id = useId();
  const submit = (): void => {
    const wrong = nameProblem(name, taken);
    if (wrong) setProblem(wrong);
    else onAdd(name.trim());
  };
  return (
    <div className={css.new}>
      <input
        autoFocus
        className={css.input}
        value={name}
        list={id}
        placeholder="Name, such as status or due"
        aria-label="Name of the new property"
        aria-invalid={!!problem}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(event) => {
          setName(event.target.value);
          setProblem(null);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') submit();
          if (event.key === 'Escape') onCancel();
        }}
        onBlur={() => (name.trim() ? submit() : onCancel())}
      />
      <datalist id={id}>
        {known.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
      {problem && (
        <p id={`${id}-problem`} role="alert" className={css.problem}>
          {problem}
        </p>
      )}
    </div>
  );
}

/** The block as it is in the file, for what the rows cannot show and for mistakes. */
function AsText({ session, front, problem, onStart, onDone }: { session: Session; front: string; problem: string | null; onStart: () => void; onDone: () => void }) {
  const [text, setText] = useState(() => yamlOf(front));
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (document.activeElement !== field.current) setText(yamlOf(front));
  }, [front]);
  return (
    <section aria-label="Properties" className={css.text}>
      {problem && <Problem>Atlas cannot read these properties. {problem}</Problem>}
      <textarea
        ref={field}
        value={text}
        rows={Math.min(16, text.split('\n').length)}
        aria-label="Properties as text"
        spellCheck={false}
        onFocus={onStart}
        onChange={({ target: { value } }) => {
          setText(value);
          session.setFront(value.trim() ? `---\n${value.replace(/\n?$/, '\n')}---\n` : '');
        }}
      />
      {!problem && (
        <Button size="small" onClick={onDone}>
          Show as rows
        </Button>
      )}
    </section>
  );
}
