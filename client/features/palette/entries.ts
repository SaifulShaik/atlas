import { closest, makeFinder, type Range } from '../../../shared/fuzzy.ts';
import { titleProblem } from '../../../shared/paths.ts';
import type { Area, NoteMeta, NotePath, SearchHit, SearchSnippet } from '../../../shared/types.ts';
import type { Command } from '../../app/commands.ts';

/** One line of the palette. `key` stays the same while the query changes. */
export type Entry = { key: string; ranges?: Range[] } & (
  | { kind: 'note'; note: NoteMeta; also?: string | null }
  | { kind: 'text'; hit: SearchHit; snippet: SearchSnippet }
  | { kind: 'command'; command: Command }
  | { kind: 'area'; area: Area }
  | { kind: 'tag'; tag: string; count: number }
  | { kind: 'create' | 'search'; query: string }
);

export interface EntryGroup {
  heading: string | null;
  entries: Entry[];
}

export interface PaletteData {
  notes: NoteMeta[];
  /** Notes in the order they were last opened or edited, without the one on screen. */
  recent: NoteMeta[];
  timeOf: (note: NoteMeta) => number;
  areas: Area[];
  commands: Command[];
}

const RECENT = 7;
const MATCHES = 40;
const TAGS = 8;
const TEXT = 5;
/** Shown before anything is typed. */
const USEFUL = ['capture', 'new-note', 'daily', 'go-search', 'commands'];

const noteEntry = (note: NoteMeta): Entry => ({ key: note.path, kind: 'note', note });
const commandEntry = (command: Command, ranges?: Range[]): Entry => ({ key: `command:${command.id}`, kind: 'command', command, ranges });
const describeCommand = ({ title, words, group }: Command) => ({ name: title, also: words ? [words] : [], place: group });

/** Prepares everything once when the palette opens. The result answers each key press. */
export function makePalette({ notes, recent, timeOf, areas, commands }: PaletteData) {
  // The palette is already open, so a command that opens it makes no sense.
  const offered = commands.filter((command) => command.id !== 'find');
  const describe = (item: Entry) => {
    if (item.kind === 'note') return { name: item.note.title, also: item.note.aliases, place: item.note.folder, time: timeOf(item.note) };
    if (item.kind === 'command') return describeCommand(item.command);
    return { name: item.kind === 'area' ? item.area.name : '' };
  };
  const everything: Entry[] = [
    ...notes.map(noteEntry),
    ...areas.map((area): Entry => ({ key: `area:${area.id}`, kind: 'area', area })),
    ...offered.map((command) => commandEntry(command)),
  ];
  const find = makeFinder(everything, describe);
  const findCommand = makeFinder(offered.filter((command) => command.id !== 'commands'), describeCommand);
  const titles = new Set(notes.map((note) => note.title.toLowerCase()));

  let tags: { tag: string; count: number }[] | null = null;
  const allTags = (): { tag: string; count: number }[] => {
    if (tags) return tags;
    const counts = new Map<string, number>();
    for (const note of notes) for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return (tags = Array.from(counts, ([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)));
  };

  const start = (): EntryGroup[] => [
    { heading: 'Recent notes', entries: recent.slice(0, RECENT).map(noteEntry) },
    { heading: 'Commands', entries: USEFUL.flatMap((id) => offered.filter((command) => command.id === id)).map((command) => commandEntry(command)) },
  ];

  const onlyCommands = (query: string): EntryGroup[] => {
    if (query) return [{ heading: null, entries: findCommand(query).map(({ item, ranges }) => commandEntry(item, ranges)) }];
    const groups = new Map<string, Entry[]>();
    for (const command of offered) if (command.id !== 'commands') groups.set(command.group, [...(groups.get(command.group) ?? []), commandEntry(command)]);
    return Array.from(groups, ([heading, entries]) => ({ heading, entries }));
  };

  /** "#cus" lists tags and the notes of the best one. "#customer acme" looks inside that tag. */
  const byTag = (query: string): EntryGroup[] => {
    const [, name = '', words = ''] = /^(\S*)\s*(.*)$/.exec(query)!;
    const chosen = /\s/.test(query) && allTags().find(({ tag }) => tag.toLowerCase() === name.toLowerCase());
    const found = name ? makeFinder(allTags(), ({ tag }) => ({ name: tag }))(name, TAGS) : allTags().map((item) => ({ item, ranges: [] as Range[] }));
    const shown = chosen ? [] : found.map(({ item, ranges }): Entry => ({ key: `tag:${item.tag}`, kind: 'tag', ...item, ranges }));
    const tag = chosen ? chosen.tag : name ? found[0]?.item.tag : undefined;
    const tagged = tag ? notes.filter((note) => note.tags.some((other) => other === tag || other.startsWith(`${tag}/`))) : [];
    const inside: Entry[] = words
      ? makeFinder(tagged, (note) => describe(noteEntry(note)))(words, MATCHES).map(({ item, ranges, also }) => ({ ...noteEntry(item), ranges, also }))
      : tagged.sort((a, b) => timeOf(b) - timeOf(a)).slice(0, MATCHES).map(noteEntry);
    return [
      { heading: null, entries: shown },
      { heading: tag ? `Notes with #${tag}` : null, entries: inside },
    ];
  };

  const byName = (query: string, hits: SearchHit[]): EntryGroup[] => {
    const found = find(query, MATCHES).map(({ item, ranges, also }): Entry => ({ ...item, ranges, also }) as Entry);
    const shown = new Set(found.flatMap((entry) => (entry.kind === 'note' ? [entry.note.path] : [])));
    const text = hits.flatMap((hit): Entry[] => {
      const snippet = shown.has(hit.path) ? undefined : hit.snippets[0];
      return snippet ? [{ key: `text:${hit.path}`, kind: 'text', hit, snippet }] : [];
    });
    const guesses = found.length ? [] : closest(query, notes, (note) => note.title).map(noteEntry);
    return [
      { heading: null, entries: found },
      { heading: 'Did you mean', entries: guesses },
      { heading: 'Inside notes', entries: text.slice(0, TEXT) },
    ];
  };

  return (typed: string, hits: SearchHit[]): { groups: EntryGroup[]; last: Entry[] } => {
    const query = typed.trim();
    const groups = !query ? start() : query.startsWith('>') ? onlyCommands(query.slice(1).trim()) : query.startsWith('#') ? byTag(typed.trimStart().slice(1)) : byName(query, hits);
    const last: Entry[] = [];
    if (query && !/^[>#]/.test(query)) {
      if (!titleProblem(query) && !titles.has(query.toLowerCase())) last.push({ key: 'create', kind: 'create', query });
      last.push({ key: 'search', kind: 'search', query });
    }
    return { groups: groups.filter(({ entries }) => entries.length), last };
  };
}

/** What to look for inside notes, or null when it is too early or the query means something else. */
export const textQuery = (typed: string): string | null => {
  const query = typed.trim();
  return query.length < 2 || /^[>#]/.test(query) ? null : query;
};

export const pathOf = (entry: Entry): NotePath | null => (entry.kind === 'note' ? entry.note.path : entry.kind === 'text' ? entry.hit.path : null);
