import { isMap, isScalar, isSeq, parseDocument, stringify, type Pair, type Scalar, type YAMLMap } from 'yaml';
import { isDay, parseDay } from '../../../../shared/dates.ts';

export type Kind = 'text' | 'list' | 'number' | 'date' | 'checkbox' | 'other';
/** A date is a string such as 2026-01-31. Null is a name without a value. */
export type Value = string | number | boolean | string[] | null;

export interface Property {
  name: string;
  kind: Kind;
  /** For "other", which holds lists of lists and the like: its text as written. */
  value: Value;
}

export interface Properties {
  list: Property[];
  /** Why they can only be edited as text. */
  problem: string | null;
}

/** These always hold several values, also when a file has only one. */
const LISTS = /^(?:tags?|alias(?:es)?|cssclass(?:es)?)$/i;

const OPEN = '---\n';
const FORMAT = { lineWidth: 0, flowCollectionPadding: false, nullStr: '' } as const;

/** Text between the lines with "---". */
export function yamlOf(front: string): string {
  const inside = front.slice(front.indexOf('\n') + 1);
  return inside.slice(0, inside.search(/^(?:---|\.\.\.)[ \t]*\n?$/m));
}

/** Puts changed text back between the lines with "---". No text, no lines. */
export function withYaml(front: string, yaml: string): string {
  if (!yaml.trim()) return '';
  const text = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
  if (!front) return `${OPEN}${text}---\n`;
  const start = front.indexOf('\n') + 1;
  return front.slice(0, start) + text + front.slice(start + yamlOf(front).length);
}

type Entry = Pair<Scalar, { range?: [number, number, number] | null; flow?: boolean } | null>;

const read = (yaml: string) => parseDocument(yaml, { keepSourceTokens: false });

const entriesOf = (map: YAMLMap): Entry[] => map.items as unknown as Entry[];
const nameOf = (entry: Entry): string => String(entry.key.value ?? '');

function mapOf(yaml: string): YAMLMap | null {
  const { contents } = read(yaml);
  return isMap(contents) ? contents : null;
}

const isPlain = (value: unknown): value is string | number | boolean | null => value === null || typeof value !== 'object';

export const guessKind = (name: string, value: unknown): Kind => {
  if (LISTS.test(name) && (value === null || typeof value === 'string' || Array.isArray(value))) return Array.isArray(value) && !value.every(isPlain) ? 'other' : 'list';
  if (Array.isArray(value)) return value.every(isPlain) ? 'list' : 'other';
  if (value !== null && typeof value === 'object') return 'other';
  if (typeof value === 'boolean') return 'checkbox';
  if (typeof value === 'number') return 'number';
  return typeof value === 'string' && isDay(value) ? 'date' : 'text';
};

/** Reads the block at the top of a file. */
export function readProperties(front: string): Properties {
  const yaml = yamlOf(front);
  const { contents, errors } = read(yaml);
  if (errors[0]) {
    const [text = '', line] = /^(.*?)(?: at line (\d+), column \d+:?)?$/.exec(errors[0].message.split('\n')[0]!)?.slice(1) ?? [];
    return { list: [], problem: `${line ? `Line ${line}: ` : ''}${text.replace(/[.:]$/, '')}.` };
  }
  if (contents === null) return { list: [], problem: null };
  if (!isMap(contents)) return { list: [], problem: 'Write each property as "name: value", on a line of its own.' };
  if (contents.flow || entriesOf(contents as unknown as YAMLMap).some(({ key }) => !isScalar(key))) return { list: [], problem: 'This way of writing properties can only be edited as text.' };
  const plain = contents.toJS(read(yaml)) as Record<string, unknown>;
  return {
    problem: null,
    list: entriesOf(contents as unknown as YAMLMap).map((entry) => {
      const name = nameOf(entry);
      const value = plain[name] ?? null;
      const kind = guessKind(name, value);
      if (kind === 'other') return { name, kind, value: yaml.slice(entry.value!.range![0], entry.value!.range![1]).trim() };
      if (kind !== 'list') return { name, kind, value: value as Value };
      const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
      return { name, kind, value: items.map((item) => String(item ?? '').trim()).filter(Boolean) };
    }),
  };
}

/** What comes after "name:", with the line break at the end. */
const written = (value: Value, flow: boolean): string => stringify({ k: value }, { ...FORMAT, collectionStyle: flow ? 'flow' : 'any' }).replace(/^\{ ?k: ?|^k:/, '').replace(/ ?\}\n$/, '\n');

function flowText(value: Value): string {
  return Array.isArray(value) ? stringify(value, { ...FORMAT, collectionStyle: 'flow' }).trimEnd() : written(value, false).trim();
}

const lineStart = (text: string, at: number): number => text.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (text: string, at: number): number => {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end + 1;
};

/** Adds a line for a new item, or takes out the lines of a removed one, so that comments next to the others stay. */
function changeItems(yaml: string, entry: Entry, before: string[], after: string[]): string | null {
  const { value } = entry;
  if (!isSeq(value) || value.flow || value.items.length !== before.length || !before.length) return null;
  const items = value.items as { range?: [number, number, number] | null }[];
  const starts = items.map((item) => (item.range ? lineStart(yaml, item.range[0]) : -1));
  if (starts.includes(-1)) return null;
  const last = items.at(-1)!.range!;
  if (after.length === before.length + 1 && before.every((item, i) => item === after[i])) {
    const at = lineEnd(yaml, last[1] > last[0] && yaml[last[1] - 1] === '\n' ? last[1] - 1 : last[1]);
    const lead = /^\s*-\s+/.exec(yaml.slice(starts[0], items[0]!.range![0]))?.[0];
    return lead ? `${yaml.slice(0, at)}${at && yaml[at - 1] !== '\n' ? '\n' : ''}${lead}${flowText(after.at(-1)!)}\n${yaml.slice(at)}` : null;
  }
  if (after.length === before.length - 1 && after.length) {
    const gone = before.findIndex((item, i) => item !== after[i]);
    if (before.toSpliced(gone, 1).some((item, i) => item !== after[i])) return null;
    const own = items[gone]!.range!;
    const end = starts[gone + 1] ?? lineEnd(yaml, own[1]);
    return yaml.slice(0, starts[gone]) + yaml.slice(end);
  }
  return null;
}

/** Changes one value. Every other character of the block stays as it is. */
export function setProperty(front: string, name: string, value: Value): string {
  const yaml = yamlOf(front);
  const entry = entriesOf(mapOf(yaml)!).find((one) => nameOf(one) === name);
  if (!entry) return addProperty(front, name, value);
  const range = entry.value?.range;
  const colon = yaml.indexOf(':', entry.key.range![1]) + 1;
  const [start, end] = range ?? [colon, colon];
  if (Array.isArray(value) && isSeq(entry.value)) {
    const before = readProperties(front).list.find((one) => one.name === name)!.value as string[];
    const changed = changeItems(yaml, entry, before, value);
    if (changed !== null) return withYaml(front, changed);
  }
  const wasBlock = start < end && yaml[end - 1] === '\n';
  const text = Array.isArray(value) ? (wasBlock && value.length ? written(value, false) : ` ${flowText(value)}\n`) : written(value, false);
  if (!wasBlock && start < end && !text.trimEnd().includes('\n') && text.trim()) return withYaml(front, yaml.slice(0, start) + text.trim() + yaml.slice(end));
  // A value that was on its own lines, or will be, starts right after the colon. A comment stays on that line.
  const after = wasBlock ? end : lineEnd(yaml, end);
  const comment = yaml.slice(end, after).trimEnd().replace(/^#/, ' #');
  const [first, ...more] = text.trimEnd().split('\n');
  return withYaml(front, `${yaml.slice(0, colon)}${[first + comment, ...more].join('\n')}\n${yaml.slice(after)}`);
}

const keyText = (name: string): string => stringify({ [name]: 0 }, FORMAT).replace(/: 0\n$/, '');

export function renameProperty(front: string, name: string, next: string): string {
  const yaml = yamlOf(front);
  const entry = entriesOf(mapOf(yaml)!).find((one) => nameOf(one) === name);
  if (!entry) return front;
  const [start, end] = entry.key.range!;
  return withYaml(front, yaml.slice(0, start) + keyText(next) + yaml.slice(end));
}

/** Takes out a property. The last one takes the whole block with it, unless there are comments. */
export function removeProperty(front: string, name: string): string {
  const yaml = yamlOf(front);
  const entry = entriesOf(mapOf(yaml)!).find((one) => nameOf(one) === name);
  if (!entry) return front;
  const end = Math.max(entry.key.range![1], entry.value?.range?.[1] ?? 0);
  return withYaml(front, yaml.slice(0, lineStart(yaml, entry.key.range![0])) + yaml.slice(yaml[end - 1] === '\n' ? end : lineEnd(yaml, end)));
}

export function addProperty(front: string, name: string, value: Value): string {
  const yaml = front ? yamlOf(front) : '';
  const text = `${keyText(name)}:${Array.isArray(value) ? ` ${flowText(value)}\n` : written(value, false)}`;
  return withYaml(front, `${yaml}${yaml && !yaml.endsWith('\n') ? '\n' : ''}${text}`);
}

/** Why a name cannot be used, or null. */
export function nameProblem(name: string, taken: string[]): string | null {
  if (!name.trim()) return 'Give the property a name.';
  return taken.some((other) => other.toLowerCase() === name.trim().toLowerCase()) ? `There is already a property called "${name.trim()}".` : null;
}

/** The same value as another kind, as far as that makes sense. */
export function convert(value: Value, kind: Kind, today: string): Value {
  const text = Array.isArray(value) ? value.join(', ') : value === null ? '' : String(value);
  switch (kind) {
    case 'list':
      return Array.isArray(value) ? value : text.split(',').map((item) => item.trim()).filter(Boolean);
    case 'number':
      return text.trim() && Number.isFinite(Number(text)) ? Number(text) : null;
    case 'checkbox':
      return /^(?:true|yes|on|1|done)$/i.test(text.trim());
    case 'date':
      return parseDay(text, today);
    default:
      return text || null;
  }
}
