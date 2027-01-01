import { parse as parseYaml } from 'yaml';
import type { Area, Heading, LinkRef, NoteMeta, RoutineLine, Task } from './types.ts';
import { areaOfPath } from './areas.ts';
import { dirname, titleOf } from './paths.ts';
import { parseTaskLine } from './tasks.ts';

export interface FrontMatter {
  props: Record<string, unknown>;
  error: string | null;
  /** Everything after the front matter. */
  body: string;
  /** How many lines the front matter takes, so body lines map back to file lines. */
  lines: number;
}

const OPEN = /^---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;

export function splitFrontMatter(source: string): FrontMatter {
  const none: FrontMatter = { props: {}, error: null, body: source, lines: 0 };
  const open = OPEN.exec(source);
  if (!open) return none;
  const rest = source.slice(open[0].length);
  const close = CLOSE.exec(rest);
  if (!close) return none;
  const yaml = rest.slice(0, close.index);
  const head = open[0] + yaml + close[0];
  const result: FrontMatter = {
    props: {},
    error: null,
    body: source.slice(head.length),
    lines: head.split('\n').length - 1,
  };
  try {
    const value: unknown = parseYaml(yaml);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      result.props = value as Record<string, unknown>;
    } else if (value != null) {
      result.error = 'Write properties as "name: value", one per line.';
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message.split('\n')[0]! : 'The properties could not be read.';
  }
  return result;
}

/**
 * Blanks out code and comments so nothing inside them counts as a link, tag or task.
 * Length and line breaks stay the same, so positions still match the original.
 */
export function maskCode(source: string): string {
  const blank = (text: string): string => text.replace(/[^\r\n]/g, ' ');
  let fence: string | null = null;
  const lines = source.split('\n').map((line) => {
    const mark = /^\s{0,3}(?:>\s?)*\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const closes = mark && mark[1]![0] === fence[0] && mark[1]!.length >= fence.length && !mark[2]!.trim();
      if (closes) fence = null;
      return blank(line);
    }
    if (mark && !(mark[1]![0] === '`' && mark[2]!.includes('`'))) {
      fence = mark[1]!;
      return blank(line);
    }
    return line;
  });
  return lines
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/%%[\s\S]*?%%/g, blank)
    .replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, blank);
}

export interface FoundLink extends LinkRef {
  /** Position of the target text in the source, for rewriting it. */
  start: number;
  end: number;
}

const WIKI = /(!?)\[\[([^[\]\n|#]*)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/g;
const MD = /(!?)\[([^\]\n]*)\]\((<[^>\n]+>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g;

/** Finds links to other notes. `masked` must come from `maskCode(source)`. */
export function findLinks(masked: string): FoundLink[] {
  const starts = lineStarts(masked);
  const links: FoundLink[] = [];
  for (const m of masked.matchAll(WIKI)) {
    // Inside tables the pipe is escaped: [[Note\|label]].
    const written = m[2]!.replace(/\\$/, '');
    const target = written.trim();
    const start = m.index + m[1]!.length + 2 + (written.length - written.trimStart().length);
    links.push({
      target,
      heading: m[3]?.replace(/\\$/, '').trim() || null,
      alias: m[4]?.trim() || null,
      embed: m[1] === '!',
      kind: 'wiki',
      line: lineAt(starts, m.index),
      start,
      end: start + target.length,
    });
  }
  for (const m of masked.matchAll(MD)) {
    let url = m[3]!;
    let start = m.index + m[0].indexOf(`](${url}`) + 2;
    if (url.startsWith('<')) {
      url = url.slice(1, -1);
      start += 1;
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(url) || url.startsWith('#') || url.startsWith('//')) continue;
    const [file = '', heading] = url.split('#');
    if (!/\.md$/i.test(file)) continue;
    links.push({
      target: decode(file).replace(/\.md$/i, ''),
      heading: heading ? decode(heading) : null,
      alias: m[2]?.trim() || null,
      embed: m[1] === '!',
      kind: 'md',
      line: lineAt(starts, m.index),
      start,
      end: start + file.length,
    });
  }
  return links.sort((a, b) => a.start - b.start);
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

function lineAt(starts: number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= index) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

const TAG = /(?:^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;

export function findTags(maskedBody: string): string[] {
  const text = maskedBody.replace(WIKI, ' ').replace(MD, ' ');
  const tags: string[] = [];
  for (const m of text.matchAll(TAG)) {
    const tag = m[1]!.replace(/[/-]+$/, '');
    if (tag && /[^\d/]/.test(tag)) tags.push(tag);
  }
  return tags;
}

function asList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return items
    .filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
    .map((item) => String(item).trim())
    .filter(Boolean);
}

/** Keeps the first spelling of each tag and drops repeats that differ only in case. */
function unique(items: string[]): string[] {
  const seen = new Map<string, string>();
  for (const item of items) if (!seen.has(item.toLowerCase())) seen.set(item.toLowerCase(), item);
  return [...seen.values()];
}

/** Plain text for previews: no marks, link labels instead of links. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[\[[^\]\n]*\]\]/g, '')
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')
    .replace(/\[\[([^[\]\n|]*)(?:\|([^[\]\n]*))?\]\]/g, (_, target: string, alias?: string) => alias || target.replace(/^.*\//, '').replace('#', ', '))
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/<\/?[a-z][^>\n]*>/gi, '')
    .replace(/^\s{0,3}>\s?(?:\[![a-z-]+\][+-]?\s*)?/gim, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/(\*\*|__|~~|==)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(^|[\s(])[*_](?=\S)([^*_\n]*?\S)[*_](?=[\s).,;:!?]|$)/gm, '$1$2')
    .replace(/`([^`\n]*)`/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function excerptOf(body: string, limit = 220): string {
  const text = body
    .split('\n')
    .filter((line) => !/^\s*(#{1,6}\s|\||(?:[-*_]\s*){3,}$)/.test(line))
    .join('\n');
  const plain = plainText(text).replace(/\s*\n+\s*/g, ' ').trim();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), limit * 0.6)).trimEnd()}…`;
}

/** Every line of a list that is not further in, with the heading it stands under. */
export function routineLines(body: string, before = 0): RoutineLine[] {
  const written = body.split('\n');
  const list: RoutineLine[] = [];
  let part = '';
  maskCode(body).split('\n').forEach((line, i) => {
    const heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) part = plainText(heading[1]!);
    else if (/^ ?(?:[-*+]|\d+[.)])\s+\S/.test(line)) list.push({ line: i + 1 + before, text: written[i]!.replace(/^ ?(?:[-*+]|\d+[.)])\s+/, '').trim(), part });
  });
  return list;
}

const typeIn = (props: Record<string, unknown>): string => (typeof props.type === 'string' ? props.type.trim().toLowerCase() : '');
/** Notes that are read line by line. */
const LISTS = new Set(['expenses', 'training', 'training log', 'meals', 'memory']);

export interface ParseInput {
  path: string;
  content: string;
  created: number;
  modified: number;
  rev: string;
  areas: Area[];
}

export function parseNote({ path, content, created, modified, rev, areas }: ParseInput): NoteMeta {
  const front = splitFrontMatter(content);
  const masked = maskCode(front.body);
  const headings: Heading[] = [];
  const tasks: Task[] = [];
  masked.split('\n').forEach((line, index) => {
    const at = index + 1 + front.lines;
    const heading = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading?.[2]) {
      headings.push({ level: heading[1]!.length, text: plainText(heading[2]), line: at });
      return;
    }
    const task = parseTaskLine(line.trimEnd());
    if (task) tasks.push({ id: `${path}:${at}`, path, line: at, ...task, text: plainText(task.text) });
  });
  const links = findLinks(masked).map(({ start: _start, end: _end, ...link }) => ({ ...link, line: link.line + front.lines }));
  return {
    path,
    title: titleOf(path),
    folder: dirname(path),
    area: areaOfPath(path, areas),
    tags: unique([...asList(front.props.tags ?? front.props.tag).map((tag) => tag.replace(/^#/, '')), ...findTags(masked)]),
    aliases: asList(front.props.aliases ?? front.props.alias),
    links,
    tasks,
    headings,
    excerpt: excerptOf(masked),
    words: masked.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0,
    ...(content.trim() ? {} : { blank: true as const }),
    created,
    modified,
    props: front.props,
    ...(typeIn(front.props) === 'routine' && { routine: routineLines(front.body, front.lines) }),
    ...(LISTS.has(typeIn(front.props)) && { entries: routineLines(front.body, front.lines) }),
    propsError: front.error,
    rev,
  };
}
