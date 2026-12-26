import { ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { closest } from '../../../shared/fuzzy.ts';
import { titleProblem } from '../../../shared/paths.ts';
import { hasFilter, parseQuery, toggleFilter, withoutFilters, type FilterKey } from '../../../shared/query.ts';
import type { SearchHit, SearchResult } from '../../../shared/types.ts';
import { currentRoute, go, useRoute } from '../../app/router.ts';
import { api, messageOf } from '../../lib/api.ts';
import { createNote } from '../../store/actions.ts';
import { useAreas, useNotes, useSettings, useVault } from '../../store/vault.ts';
import { AreaDot, Button, Empty, IconButton, Marked, Menu, NoteLink, Page, Problem, Row, Rows, TimeAgo, type MenuEntry } from '../../ui/index.ts';
import css from './search.module.css';

const WAIT = 120;
const ADDRESS_WAIT = 400;
const STEP = 100;

/** The last answer, so going back from a note shows the same list at the same place. */
let kept: { result: SearchResult; limit: number; opened: string | null } | null = null;

const plural = (count: number): string => (count === 1 ? '1 note' : `${count} notes`);

function Hit({ hit }: { hit: SearchHit }) {
  const note = useNotes().get(hit.path);
  const areas = useAreas();
  const area = areas.find(({ id }) => id === hit.area);
  const folder = hit.path.split('/').slice(0, -1);
  // An area and its folder usually have the same name. Saying it once is enough.
  const place = area ? [area.name, ...folder.slice(1)] : folder;
  return (
    <li className={css.hit}>
      <NoteLink path={hit.path} className={css.title} data-result={hit.path}>
        <AreaDot id={hit.area} />
        <span className={css.name}>
          <Marked text={hit.title} ranges={hit.titleRanges} />
        </span>
        <span className={css.where}>{place.join(' / ')}</span>
        {note && <TimeAgo time={note.modified} className={css.time} />}
      </NoteLink>
      {hit.snippets.map(({ line, text, ranges }) => (
        <NoteLink key={line} path={hit.path} line={line} className={css.line} data-result={`${hit.path}:${line}`}>
          <Marked text={text} ranges={ranges} />
        </NoteLink>
      ))}
      {!hit.snippets.length && note?.excerpt && <p className={css.excerpt}>{note.excerpt}</p>}
    </li>
  );
}

/** Small menus that write filters into the search, so people learn to type them. */
function Filters({ query, change }: { query: string; change: (query: string) => void }) {
  const areas = useAreas();
  const notes = useNotes();
  const folders = useVault((state) => state.folders);
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes.values()) for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
  }, [notes]);

  const item = (key: FilterKey, value: string, label: string, more: Partial<Exclude<MenuEntry, string | false | null | undefined>> = {}): MenuEntry => ({
    label,
    checked: hasFilter(query, key, value),
    run: () => change(toggleFilter(query, key, value)),
    ...more,
  });
  const menus: { label: string; entries: MenuEntry[] }[] = [
    { label: 'Area', entries: areas.map((area) => item('area', area.name, area.name, { leading: <AreaDot id={area.id} /> })) },
    { label: 'Folder', entries: folders.map((folder) => item('in', folder, folder)) },
    { label: 'Tag', entries: tags.map(([tag]) => item('tag', tag, tag)) },
    { label: 'Only', entries: [item('is', 'task', 'With open tasks'), item('has', 'link', 'With links'), item('is', 'orphan', 'Not connected to any note')] },
  ];
  return (
    <div className={css.filters} role="group" aria-label="Filters">
      {menus.map(
        ({ label, entries }) =>
          entries.length > 0 && (
            <Menu key={label} label={label} entries={entries}>
              <Button variant="quiet" size="small">
                {label}
                <ChevronDown size={13} strokeWidth={2} aria-hidden />
              </Button>
            </Menu>
          ),
      )}
    </div>
  );
}

function Tips({ change }: { change: (query: string) => void }) {
  const example = (text: string) => (
    <button type="button" className={css.example} onClick={() => change(text)}>
      {text}
    </button>
  );
  return (
    <p className={css.tips}>
      Finds notes that hold all your words, in any order. Use "quotes" for words that stand together and -minus to leave a word out. Filters work too: {example('is:task')}, {example('is:orphan')} or {example('has:link')}.
    </p>
  );
}

function NothingFound({ query, change }: { query: string; change: (query: string) => void }) {
  const notes = useNotes();
  const inbox = useSettings().folders.inbox;
  const { filters } = parseQuery(query);
  const words = withoutFilters(query);
  const near = useMemo(() => closest(words, notes.values(), (note) => note.title), [notes, words]);
  const canCreate = !!words && !titleProblem(words);
  return (
    <>
      <Empty
        title="No note matches this search"
        actions={
          (filters.length > 0 && words) || canCreate ? (
            <>
              {filters.length > 0 && words && <Button onClick={() => change(words)}>Search without filters</Button>}
              {canCreate && <Button onClick={() => createNote(inbox, words)}>Create a note called "{words}"</Button>}
            </>
          ) : undefined
        }
      >
        {near.length ? 'These titles look similar.' : 'Try fewer words, or only the start of a word.'}
      </Empty>
      {near.length > 0 && (
        <Rows label="Similar titles">
          {near.map((note) => (
            <Row key={note.path} note={note.path} lead={<AreaDot id={note.area} />} title={note.title} side={note.folder} />
          ))}
        </Rows>
      )}
    </>
  );
}

export default function SearchView() {
  const route = useRoute((state) => state.route);
  const wanted = route.view === 'search' ? (route.query ?? '') : '';
  const notes = useNotes();
  const [query, setQuery] = useState(wanted);
  const [limit, setLimit] = useState(() => (kept?.result.query === wanted.trim() ? kept.limit : STEP));
  const [result, setResult] = useState<SearchResult | null>(() => (kept?.result.query === wanted.trim() ? kept.result : null));
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const text = query.trim();

  // Back from a note: the same line has the focus again. Otherwise people start to type.
  // This also runs when React only hid the view for a moment, so it asks what was opened last.
  useLayoutEffect(() => {
    const opened = kept?.opened;
    const line = opened ? list.current?.querySelector<HTMLElement>(`[data-result="${CSS.escape(opened)}"]`) : null;
    if (line) line.focus();
    else field.current?.focus();
  }, []);

  /** The address follows the field after a pause, without a new step in the history. */
  const written = useRef(wanted);
  const writeAddress = (): void => {
    if (written.current === text || currentRoute().view !== 'search') return;
    written.current = text;
    go({ view: 'search', query: text || undefined }, { replace: true });
  };
  useEffect(() => {
    const timer = setTimeout(writeAddress, ADDRESS_WAIT);
    return () => clearTimeout(timer);
  });

  // Another search came in from the address, for example from the palette or the Back button.
  useEffect(() => {
    if (route.view !== 'search' || wanted === written.current) return;
    written.current = wanted;
    setQuery(wanted);
    field.current?.focus();
  }, [route]);

  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!text) {
      setResult(null);
      setError(null);
      return;
    }
    const request = new AbortController();
    const search = (): void => {
      asked.current = text;
      api.search(text, request.signal, limit).then(
        (answer) => {
          kept = { result: answer, limit, opened: null };
          setResult(answer);
          setError(null);
        },
        (reason: unknown) => request.signal.aborted || setError(messageOf(reason)),
      );
    };
    // The first search starts at once, the next ones wait for a short pause.
    const timer = setTimeout(search, asked.current === null ? 0 : WAIT);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [text, limit, notes, attempt]);

  const change = (next: string): void => {
    setQuery(next);
    setLimit(STEP);
  };
  const pickFilter = (next: string): void => {
    change(next);
    field.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    const lines = [...(list.current?.querySelectorAll<HTMLElement>('[data-result]') ?? [])];
    const at = lines.indexOf(document.activeElement as HTMLElement);
    const inField = document.activeElement === field.current;
    let next: HTMLElement | null | undefined;
    if (event.key === 'ArrowDown' && (at >= 0 || inField)) next = lines[at + 1];
    else if (event.key === 'ArrowUp' && at >= 0) next = at ? lines[at - 1] : field.current;
    else if (event.key === 'Home' && at >= 0) next = lines[0];
    else if (event.key === 'End' && at >= 0) next = lines.at(-1);
    else if (event.key === 'Enter' && inField) {
      // An answer to an earlier text must not open the wrong note.
      if (result?.query === text) lines[0]?.click();
    }
    else if (event.key === 'Escape' && at >= 0) next = field.current;
    else return;
    event.preventDefault();
    next?.focus();
  };

  const { unknown } = parseQuery(text);
  const shown = text ? result : null;
  const more = shown ? shown.total - shown.hits.length : 0;

  return (
    <Page title="Search">
      <div
        className={css.search}
        onKeyDown={onKeyDown}
        onClickCapture={(event) => {
          const line = (event.target as Element).closest<HTMLElement>('[data-result]');
          if (!line) return;
          // Going back must lead to this search, also when the address is still behind.
          writeAddress();
          if (kept) kept.opened = line.dataset.result!;
        }}
      >
        <div className={css.top}>
          <div className={css.field}>
            <Search size={17} strokeWidth={1.75} aria-hidden />
            <input ref={field} type="text" aria-label="Search all notes" placeholder="Search all notes" autoComplete="off" spellCheck={false} maxLength={500} value={query} onChange={(event) => change(event.target.value)} />
            {query && <IconButton label="Clear the search" icon={X} size="small" onClick={() => pickFilter('')} />}
          </div>
          <div className={css.bar}>
            <Filters query={query} change={pickFilter} />
            <p role="status" className={css.count}>
              {shown && (more > 0 ? `First ${shown.hits.length} of ${plural(shown.total)}` : plural(shown.total))}
            </p>
          </div>
        </div>
        {unknown.length > 0 && <p className={css.tips}>There is no filter {unknown.join(' or ')}. Use is:task, is:orphan or has:link.</p>}
        {error && <Problem action={<Button onClick={() => setAttempt(attempt + 1)}>Try again</Button>}>{error}</Problem>}
        {!text && <Tips change={pickFilter} />}
        {shown && !error && shown.total === 0 && !(unknown.length > 0 && !parseQuery(text).terms.length) && <NothingFound query={text} change={pickFilter} />}
        {shown && shown.hits.length > 0 && (
          <>
            <ul ref={list} className={css.hits} aria-label="Results">
              {shown.hits.map((hit) => (
                <Hit key={hit.path} hit={hit} />
              ))}
            </ul>
            {more > 0 && <Button onClick={() => setLimit(limit + 2 * STEP)}>Show more</Button>}
          </>
        )}
      </div>
    </Page>
  );
}
