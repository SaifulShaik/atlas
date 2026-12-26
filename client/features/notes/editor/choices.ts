import type { Area, NoteMeta, NotePath } from '../../../../shared/types.ts';
import { addDays, fromDay, parseDay } from '../../../../shared/dates.ts';
import { makeFinder, type Range } from '../../../../shared/fuzzy.ts';
import type { Resolver } from '../../../../shared/links.ts';
import { dirname, inFolder, safeTitle, stripMd, titleOf } from '../../../../shared/paths.ts';
import { longDate, shortDate } from '../../../lib/time.ts';

/** The shortest text for a link to a note: its name, or its path when another note has the same name. */
export function targetFor(path: NotePath, from: NotePath, resolve: Resolver): string {
  const title = titleOf(path);
  return resolve(title, from) === path ? title : stripMd(path);
}

/** One line in the list that opens while someone writes. */
export interface Choice {
  label: string;
  /** Grey text after the label. */
  detail?: string;
  /** Colour step of the area. Null draws the grey dot, undefined none. */
  hue?: number | null;
  /** Letters of the label that match. */
  ranges?: Range[];
  /** What is written into the note. */
  text: string;
  /** Set when choosing it makes a new note first. */
  create?: { folder: string; title: string };
}

/** What someone is writing before the cursor, and what can finish it. */
export type Wanted = { kind: 'note' | 'heading' | 'tag' | 'day' | 'insert'; from: number; typed: string; target?: string };

/** Looks at the text of the line in front of the cursor. `from` counts from the start of the line. */
export function wantedIn(before: string): Wanted | null {
  const link = /\[\[([^[\]\n|]*)$/.exec(before);
  if (link) {
    const typed = link[1]!;
    const hash = typed.indexOf('#');
    if (hash < 0) return { kind: 'note', from: before.length - typed.length, typed };
    return { kind: 'heading', from: before.length - typed.length + hash + 1, typed: typed.slice(hash + 1), target: typed.slice(0, hash) };
  }
  const day = /(?:^|\s)due:\s?([\w -]*)$/i.exec(before);
  if (day) return { kind: 'day', from: before.length - day[1]!.length, typed: day[1]! };
  const tag = /(?:^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)$/u.exec(before);
  if (tag) return { kind: 'tag', from: before.length - tag[1]!.length, typed: tag[1]! };
  const insert = /(?:^|\s)\/((?:[\p{L}\d][\p{L}\d ]*)?)$/u.exec(before);
  return insert && insert[1]!.length < 24 ? { kind: 'insert', from: before.length - insert[1]!.length - 1, typed: insert[1]! } : null;
}

const MOST = 30;

interface Vault {
  notes: Map<NotePath, NoteMeta>;
  areas: Area[];
  /** Folder of the templates. Nobody links to those. */
  templates: string;
  resolve: Resolver;
}

const finders = new WeakMap<Map<NotePath, NoteMeta>, ReturnType<typeof makeFinder<NoteMeta>>>();

/** Notes that fit the letters. The last choice makes a new one, unless there is a note with exactly that name. */
export function noteChoices(typed: string, from: NotePath, { notes, areas, templates, resolve }: Vault, now?: number): Choice[] {
  let find = finders.get(notes);
  if (!find) finders.set(notes, (find = makeFinder(notes.values(), ({ title, aliases, folder, modified }) => ({ name: title, also: aliases, place: folder, time: modified }))));
  const usable = (note: NoteMeta): boolean => note.path !== from && !inFolder(note.path, templates);
  const found = typed.trim()
    ? find(typed, MOST * 2, now).filter(({ item }) => usable(item))
    : [...notes.values()].filter(usable).sort((a, b) => b.modified - a.modified).map((item) => ({ item, ranges: [] as Range[], also: null }));
  const choices: Choice[] = found.slice(0, MOST).map(({ item, ranges, also }) => {
    const target = targetFor(item.path, from, resolve);
    const area = areas.find((one) => one.id === item.area);
    const place = area && inFolder(item.folder, area.folder) ? [area.name, item.folder.slice(area.folder.length + 1)].filter(Boolean).join('/') : item.folder;
    return {
      label: item.title,
      ranges,
      detail: also ? `${also} · ${place}` : place,
      hue: area?.hue ?? null,
      // Someone who types another name of a note wants to read that name.
      text: also ? `${target}|${also}` : target === item.title ? target : `${target}|${item.title}`,
    };
  });
  const wanted = typed.trim().replace(/\.md$/i, '');
  if (!wanted || resolve(wanted, from)) return choices;
  const title = safeTitle(titleOf(wanted), '');
  if (!title) return choices;
  const folder = wanted.includes('/') ? dirname(wanted) : dirname(from);
  return [...choices, { label: `Create "${title}"`, detail: folder || 'Top folder', text: title, create: { folder, title } }];
}

const contains = (text: string, typed: string): boolean => text.toLowerCase().includes(typed.trim().toLowerCase());

export function headingChoices(typed: string, note: NoteMeta | undefined): Choice[] {
  // A "#" or "|" in a heading would end the link early.
  const names = new Set((note?.headings ?? []).map(({ text }) => text.replace(/[#|[\]]/g, ' ').replace(/\s+/g, ' ').trim()));
  return [...names].filter((text) => text && contains(text, typed)).map((text) => ({ label: text, text }));
}

export function tagChoices(typed: string, notes: Iterable<NoteMeta>): Choice[] {
  const counts = new Map<string, number>();
  for (const { tags } of notes) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const starts = (tag: string): number => Number(tag.toLowerCase().startsWith(typed.toLowerCase()));
  return [...counts]
    // The half-written tag itself may already be saved in this note.
    .filter(([tag, count]) => contains(tag, typed) && !(tag === typed && count === 1))
    .sort(([a, many], [b, more]) => starts(b) - starts(a) || more - many || a.localeCompare(b))
    .slice(0, MOST)
    .map(([tag, count]) => ({ label: tag, detail: count === 1 ? '1 note' : `${count} notes`, text: tag }));
}

const weekday = (day: string): string => longDate(day).split(/[ ,]/)[0]!;

/** Days people can mean. Words such as "friday" or "in 3 days" count too. */
export function dayChoices(typed: string, today: string): Choice[] {
  const asked = parseDay(typed.replace(/\s+/g, ' '), today);
  const week = Array.from({ length: 5 }, (_, i) => addDays(today, i + 2));
  const names: [string, string][] = [
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ...week.map((day): [string, string] => [weekday(day), day]),
    ['Next week', addDays(today, 7)],
  ];
  const whole = /^\d{4}-\d{2}-\d{2}$/.test(typed.trim());
  const fits = whole ? [] : names.filter(([name]) => name.toLowerCase().startsWith(typed.trim().toLowerCase()));
  const all = asked && !fits.some(([, day]) => day === asked) ? [[weekday(asked), asked] as [string, string], ...fits] : fits;
  return all.map(([label, day]) => ({ label, detail: shortDate(fromDay(day).getTime(), fromDay(today).getTime()), text: day }));
}

export interface Insert {
  label: string;
  /** The Markdown for it, so that people learn it on the way. */
  detail: string;
  words: string;
  text: string;
  /** Where the cursor goes, counted from the start of the text. Without it, to the end. */
  cursor?: number;
  /** Needs a line of its own. */
  block: boolean;
}

export const INSERTS: Insert[] = [
  { label: 'Heading', detail: '##', words: 'title section h2', text: '## ', block: true },
  { label: 'Smaller heading', detail: '###', words: 'title section h3', text: '### ', block: true },
  { label: 'List', detail: '-', words: 'bullets points', text: '- ', block: true },
  { label: 'Numbered list', detail: '1.', words: 'steps order', text: '1. ', block: true },
  { label: 'Task', detail: '- [ ]', words: 'todo checkbox', text: '- [ ] ', block: true },
  { label: 'Table', detail: '| |', words: 'grid columns rows', text: '| Name | Notes |\n| --- | --- |\n|  |  |\n', cursor: 2, block: true },
  { label: 'Quote', detail: '>', words: 'said', text: '> ', block: true },
  { label: 'Callout', detail: '> [!note]', words: 'box warning tip important', text: '> [!note] ', block: true },
  { label: 'Code', detail: '```', words: 'program monospace', text: '```\n\n```\n', cursor: 4, block: true },
  { label: 'Divider', detail: '---', words: 'line rule separator', text: '---\n', block: true },
  { label: 'Link to a note', detail: '[[ ]]', words: 'connect page', text: '[[', block: false },
  { label: 'Due date', detail: 'due:', words: 'deadline when day', text: 'due:', block: false },
];

/** Fills in what a template leaves open. */
export const fillTemplate = (text: string, title: string, now: Date, day: string): string =>
  text
    .replaceAll('{{date}}', day)
    .replaceAll('{{title}}', title)
    .replaceAll('{{time}}', now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
