import type { NoteMeta, Settings } from './types.ts';
import { isDay, parseDay } from './dates.ts';
import { inFolder, titleOf } from './paths.ts';
import { addProperty, readProperties, removeProperty, setProperty, type Value } from './properties.ts';
import { splitFrontMatter } from './parse.ts';

/**
 * Notes with typed properties, such as `type: subscription`. People write them by hand, also in other apps,
 * so every value may be missing or nonsense. Reading never fails: what makes no sense is null.
 */
export type Props = Record<string, unknown>;

/** "Cancel by", "cancel-by" and "cancelBy" are the same name. */
export const sameName = (name: string): string =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();

/** The first of these names that has a value. */
function valueOf(props: Props, names: string[]): unknown {
  const wanted = names.map(sameName);
  const found = Object.entries(props).filter(([, value]) => value !== null && value !== undefined && value !== '');
  for (const name of wanted) {
    const entry = found.find(([key]) => sameName(key) === name);
    if (entry) return Array.isArray(entry[1]) ? entry[1][0] : entry[1];
  }
  return null;
}

/** One line of text, or null. */
export function textOf(props: Props, ...names: string[]): string | null {
  const value = valueOf(props, names);
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return String(value).replace(/\s+/g, ' ').trim() || null;
}

/** A whole number from 0 up, such as days, or null. */
export function countOf(props: Props, ...names: string[]): number | null {
  const count = /^\d{1,4}(?!\d)/.exec(textOf(props, ...names) ?? '')?.[0];
  return count === undefined ? null : Number(count);
}

/** Yes for `true`, "yes" and "x". */
export function flagOf(props: Props, ...names: string[]): boolean {
  const value = valueOf(props, names);
  return value === true || (typeof value === 'string' && /^(?:true|yes|x)$/i.test(value.trim()));
}

/** A day as people write it: "2026-03-04", "2026-3-4", "4 March 2026". Without a year it could be any year, so it is none. */
export function readDate(text: string): string | null {
  const [, year, month = '', day = ''] = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(text.trim()) ?? [];
  if (year) {
    const full = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return isDay(full) ? full : null;
  }
  return /\b\d{4}\b/.test(text) ? parseDay(text, '2000-01-01') : null;
}

export function dayOf(props: Props, ...names: string[]): string | null {
  const text = textOf(props, ...names);
  return text && readDate(text);
}

/** Whether a note says it is of this type. Templates show how to write one, so they are none. */
export const isOfType = (note: NoteMeta, type: string, { folders }: Pick<Settings, 'folders'>): boolean =>
  textOf(note.props, 'type')?.toLowerCase() === type && !inFolder(note.path, folders.templates);

/** Notes in a folder of this name whose properties cannot be read. They would be missing without a word. */
export const unreadable = (notes: Iterable<NoteMeta>, folder: string): NoteMeta[] =>
  [...notes].filter((note) => note.propsError !== null && titleOf(note.folder).toLowerCase() === folder.toLowerCase());

export type Change = Record<string, Value | undefined>;

/**
 * Changes some properties of a note. Null takes one out, undefined leaves it. Everything else stays as it was
 * written, and a name keeps its spelling.
 */
export function changeProps(content: string, change: Change): string {
  const { body } = splitFrontMatter(content);
  const start = content.length - body.length;
  let front = content.slice(0, start).replaceAll('\r\n', '\n');
  if (front && readProperties(front).problem) throw new Error('The properties of this note cannot be read. Open it and repair the lines at the top first.');
  for (const [name, value] of Object.entries(change)) {
    if (value === undefined) continue;
    const there = front ? readProperties(front).list.find((one) => sameName(one.name) === sameName(name))?.name : undefined;
    if (there !== undefined) front = value === null ? removeProperty(front, there) : setProperty(front, there, value);
    else if (value !== null) front = addProperty(front, name, value);
  }
  return (content.includes('\r\n') ? front.replaceAll('\n', '\r\n') : front) + body;
}
