import { FilePlus2, Hash, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { SearchHit } from '../../../shared/types.ts';
import { allCommands } from '../../app/commands.ts';
import { currentRoute, go } from '../../app/router.ts';
import { api } from '../../lib/api.ts';
import { matchesKeys } from '../../lib/keys.ts';
import { createNote } from '../../store/actions.ts';
import { lastOpened } from '../../store/recent.ts';
import { openNote } from '../../store/tabs.ts';
import { useUi } from '../../store/ui.ts';
import { isTemplate, useVault } from '../../store/vault.ts';
import { AreaDot, Dialog, Kbd, Marked, useCombobox } from '../../ui/index.ts';
import { makePalette, pathOf, textQuery, type Entry } from './entries.ts';
import css from './palette.module.css';

const WAIT = 130;

const close = (): void => useUi.setState({ palette: null });

/** Looks inside the notes while someone types. The last answer stays until the next one is here. */
function useTextHits(typed: string): SearchHit[] {
  const query = textQuery(typed);
  const [hits, setHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    if (!query) {
      setHits([]);
      return;
    }
    const request = new AbortController();
    const timer = setTimeout(() => {
      // Names are found without the server, so a failed request only leaves this part empty.
      api.search(query, request.signal, 20).then(
        (result) => setHits(result.hits),
        () => request.signal.aborted || setHits([]),
      );
    }, WAIT);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [query]);
  return hits;
}

/** Everything after the mark on the left. */
function Content({ entry, heading }: { entry: Entry; heading?: string | null }) {
  const { ranges = [] } = entry;
  switch (entry.kind) {
    case 'note':
      return (
        <>
          <span className={css.name}>
            <Marked text={entry.note.title} ranges={ranges} />
          </span>
          {entry.also && <span className={css.also}>{entry.also}</span>}
          <span className={css.where}>{entry.note.folder.replaceAll('/', ' / ')}</span>
        </>
      );
    case 'text':
      return (
        <>
          <span className={css.name}>
            <Marked text={entry.snippet.text} ranges={entry.snippet.ranges} />
          </span>
          <span className={css.where}>{entry.hit.title}</span>
        </>
      );
    case 'command':
      return (
        <>
          <span className={css.name}>
            <Marked text={entry.command.title} ranges={ranges} />
          </span>
          <span className={css.where}>{entry.command.group !== heading && entry.command.group}</span>
          {entry.command.keys && <Kbd keys={entry.command.keys} />}
        </>
      );
    case 'area':
      return (
        <>
          <span className={css.name}>
            <Marked text={entry.area.name} ranges={ranges} />
          </span>
          <span className={css.where}>Area</span>
        </>
      );
    case 'tag':
      return (
        <>
          <span className={css.name}>
            <Marked text={entry.tag} ranges={ranges} />
          </span>
          <span className={css.where}>{entry.count === 1 ? '1 note' : `${entry.count} notes`}</span>
        </>
      );
    default:
      return (
        <span className={css.name}>
          {entry.kind === 'create' ? 'Create a note called' : 'Search all notes for'} "{entry.query}"
        </span>
      );
  }
}

function Mark({ entry }: { entry: Entry }) {
  if (entry.kind === 'note' || entry.kind === 'text') return <AreaDot id={entry.kind === 'note' ? entry.note.area : entry.hit.area} />;
  if (entry.kind === 'area') return <AreaDot id={entry.area.id} />;
  const Icon = entry.kind === 'command' ? entry.command.icon : entry.kind === 'tag' ? Hash : entry.kind === 'create' ? FilePlus2 : Search;
  return Icon ? <Icon size={16} strokeWidth={1.75} aria-hidden /> : null;
}

function Finder({ start }: { start: string }) {
  const [query, setQuery] = useState(start);
  const hits = useTextHits(query);
  const { notes, settings } = useVault();

  const answer = useMemo(() => {
    const route = currentRoute();
    const here = route.view === 'note' ? route.path : null;
    const timeOf = (note: { path: string; modified: number }): number => Math.max(lastOpened(note.path), note.modified);
    const all = [...notes.values()].filter((note) => !isTemplate(note.path, settings));
    const recent = all.filter((note) => note.path !== here).sort((a, b) => timeOf(b) - timeOf(a));
    return makePalette({ notes: all, recent, timeOf, areas: settings.areas, commands: allCommands() });
  }, [notes, settings]);
  const { groups, last } = useMemo(() => answer(query, hits), [answer, query, hits]);

  const byKey = new Map([...groups.flatMap(({ entries }) => entries), ...last].map((entry) => [entry.key, entry]));

  const pick = (key: string, event: KeyboardEvent | MouseEvent): void => {
    const entry = byKey.get(key)!;
    const newTab = event.metaKey || event.ctrlKey;
    if (entry.kind === 'tag') {
      setQuery(`#${entry.tag} `);
      return;
    }
    close();
    if (entry.kind === 'command') void entry.command.run();
    else if (entry.kind === 'area') go({ view: 'company', area: entry.area.id });
    else if (entry.kind === 'create') void createNote(settings.folders.inbox, entry.query, '', { newTab });
    else if (entry.kind === 'search') go({ view: 'search', query: entry.query });
    else openNote(pathOf(entry)!, { newTab, line: entry.kind === 'text' ? entry.snippet.line : undefined });
  };
  const box = useCombobox({ keys: [...byKey.keys()], query, onPick: pick });

  const row = (entry: Entry, heading: string | null = null) => (
    <div key={entry.key} {...box.option(entry.key)} className={css.row}>
      <span className={css.mark}>
        <Mark entry={entry} />
      </span>
      <Content entry={entry} heading={heading} />
    </div>
  );

  return (
    <Dialog label="Find anything" onClose={close} high wide>
      <div
        className={css.palette}
        onKeyDown={(event) => {
          // The keys that open the palette also close it.
          if (!['mod+k', 'mod+p', 'mod+o', 'mod+shift+p'].some((keys) => matchesKeys(event.nativeEvent, keys))) return;
          event.preventDefault();
          close();
        }}
      >
        <div className={css.field}>
          <Search size={17} strokeWidth={1.75} aria-hidden />
          <input
            aria-label="Find a note or a command"
            placeholder="Find a note, > for commands, # for tags"
            value={query}
            autoFocus
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            {...box.input}
          />
        </div>
        <div role="listbox" id={box.listId} aria-label="Results" className={css.results}>
          <div role="presentation" className={css.scroll}>
            {groups.map(({ heading, entries }) => (
              <div key={heading ?? entries[0]!.kind} role="group" aria-label={heading ?? 'Matches'}>
                {heading && (
                  <div role="presentation" className={css.heading}>
                    {heading}
                  </div>
                )}
                {entries.map((entry) => row(entry, heading))}
              </div>
            ))}
            {!groups.length && <p className={css.none}>{query.startsWith('>') ? 'No command has this name.' : query.startsWith('#') ? 'No tag has this name.' : 'No note or command has this name.'}</p>}
          </div>
          {last.length > 0 && (
            <div role="group" aria-label="More" className={css.last}>
              {last.map((entry) => row(entry))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** The window behind Cmd+K. Mounted only while it is open. */
export default function Palette() {
  const palette = useUi((state) => state.palette);
  return palette && <Finder key={palette} start={palette === 'commands' ? '>' : ''} />;
}
