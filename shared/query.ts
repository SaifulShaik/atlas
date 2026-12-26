import { fold } from './fuzzy.ts';

/** Filters people can write in a search, such as tag:customer or -in:Archive. */
export const FILTERS = ['tag', 'area', 'in', 'is', 'has'] as const;
export type FilterKey = (typeof FILTERS)[number];

/** The filters that know only a few answers. */
export const CHOICES: Partial<Record<FilterKey, string[]>> = { is: ['task', 'orphan'], has: ['link'] };

export interface Filter {
  key: FilterKey;
  /** As written, without quotes. */
  value: string;
  not: boolean;
}

export interface Term {
  /** Folded, so it can be compared with folded text. */
  text: string;
  /** Written in quotes: the words must stand next to each other. */
  phrase: boolean;
  not: boolean;
}

export interface Query {
  terms: Term[];
  filters: Filter[];
  /** Filters nobody knows, such as "is:blue", as written. */
  unknown: string[];
}

const MAX_LENGTH = 500;
const MAX_PARTS = 16;

interface Part {
  not: boolean;
  key: string | null;
  value: string;
  quoted: boolean;
  start: number;
  end: number;
}

/** Splits a search into its parts. Every character is read once, so no input can make it slow. */
function partsOf(source: string): Part[] {
  const parts: Part[] = [];
  const isSpace = (at: number): boolean => /\s/.test(source[at]!);
  let at = 0;
  while (at < source.length) {
    if (isSpace(at)) {
      at++;
      continue;
    }
    const start = at;
    const not = source[at] === '-';
    if (not) at++;
    let word = '';
    let key: string | null = null;
    let quoted = false;
    while (at < source.length && !isSpace(at)) {
      const char = source[at]!;
      if (char === '"' && !word) {
        const close = source.indexOf('"', at + 1);
        word = source.slice(at + 1, close < 0 ? undefined : close);
        at = close < 0 ? source.length : close + 1;
        quoted = true;
        break;
      }
      if (char === '#' && !word && !key) key = 'tag';
      else if (char === ':' && !key && (FILTERS as readonly string[]).includes(word.toLowerCase())) [key, word] = [word.toLowerCase(), ''];
      else word += char;
      at++;
    }
    parts.push({ not, key, value: word.trim(), quoted, start, end: at });
  }
  return parts;
}

/** Reads a search. Odd input never fails: what makes no sense is left out. */
export function parseQuery(source: string): Query {
  const query: Query = { terms: [], filters: [], unknown: [] };
  for (const { key, value, not, quoted } of partsOf(source.slice(0, MAX_LENGTH).normalize('NFC')).slice(0, MAX_PARTS)) {
    // "tag:" is a filter someone is still typing.
    if (!value) continue;
    if (!key) {
      const text = fold(value).replace(/\s+/g, ' ');
      query.terms.push({ text, phrase: quoted && text.includes(' '), not });
      continue;
    }
    const choices = CHOICES[key as FilterKey];
    const choice = choices?.find((item) => item === value.toLowerCase());
    if (!choices || choice) query.filters.push({ key: key as FilterKey, value: choice ?? value, not });
    else if (!choices.some((item) => item.startsWith(value.toLowerCase()))) query.unknown.push(`${key}:${value}`);
  }
  return query;
}

const written = (key: FilterKey, value: string): string => `${key}:${/\s/.test(value) ? `"${value}"` : value}`;

const isPart = ({ key, value, not }: Part, wanted: FilterKey, text?: string): boolean =>
  key === wanted && !not && (text === undefined || fold(value) === fold(text.normalize('NFC')));

export const hasFilter = (source: string, key: FilterKey, value: string): boolean => partsOf(source).some((part) => isPart(part, key, value));

/** Writes a filter into the search, or takes it out when it is there. A note has one area, so a new one replaces the old. */
export function toggleFilter(source: string, key: FilterKey, value: string): string {
  const on = hasFilter(source, key, value);
  const drop = partsOf(source).filter((part) => (on ? isPart(part, key, value) : !part.value || ((key === 'area' || key === 'in') && isPart(part, key))));
  let rest = source;
  for (const { start, end } of drop.reverse()) rest = `${rest.slice(0, start)} ${rest.slice(end)}`;
  rest = rest.replace(/\s+/g, ' ').trim();
  return on ? rest : [rest, written(key, value)].filter(Boolean).join(' ');
}

/** The same search without its filters, to look everywhere. */
export function withoutFilters(source: string): string {
  return partsOf(source)
    .filter(({ key }) => !key)
    .map(({ start, end }) => source.slice(start, end))
    .join(' ');
}
