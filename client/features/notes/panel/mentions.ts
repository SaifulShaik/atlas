import type { LinkRef } from '../../../../shared/types.ts';
import { isDay } from '../../../../shared/dates.ts';
import { findLinks, maskCode, plainText, splitFrontMatter } from '../../../../shared/parse.ts';
import { titleOf } from '../../../../shared/paths.ts';
import { parseTaskLine } from '../../../../shared/tasks.ts';

/** A sentence the way people read it, with the part it is shown for. */
export interface Quote {
  text: string;
  range: [start: number, end: number];
}

/** Stands for that part while the Markdown marks around it are removed. */
const HERE = '\uE000';
const LONGEST = 150;

/** The sentence around a part of a line, without Markdown marks. Short lines are shown whole. */
export function quoteOf(line: string, start: number, end: number, label = line.slice(start, end)): Quote {
  const marked = line.slice(0, start) + HERE + line.slice(end);
  let plain = plainText(parseTaskLine(marked)?.text ?? marked).replace(/^#{1,6}\s+/, '');
  if (plain.startsWith('|')) plain = plain.replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ', ');
  let [before = '', after = ''] = plain.split(HERE);
  if (plain.length > LONGEST) {
    before = before.slice(Math.max(0, before.search(/(?<=[.!?…]["')]*\s+)[^.!?…]*$/))).trimStart();
    after = /^.*?[.!?…](?=["')]*(?:\s|$))["')]*/.exec(after)?.[0] ?? after;
    if (before.length > LONGEST / 2) before = `…${before.slice(before.indexOf(' ', before.length - LONGEST / 2) + 1)}`;
    const room = Math.max(30, LONGEST - before.length - label.length);
    if (after.length > room) after = `${after.slice(0, Math.max(after.lastIndexOf(' ', room), 20)).trimEnd()}…`;
  }
  return { text: before + label + after, range: [before.length, before.length + label.length] };
}

/** The sentence around the first link on a line that leads to the right place. */
export function linkQuote(line: string, leadsHere: (link: LinkRef) => boolean): Quote | null {
  const link = findLinks(maskCode(line)).find(leadsHere);
  if (!link) return null;
  const wiki = link.kind === 'wiki';
  const open = line.lastIndexOf('[', wiki ? link.start - 2 : line.lastIndexOf('](', link.start) - 1);
  const start = line[open - 1] === '!' ? open - 1 : open;
  const close = line.indexOf(wiki ? ']]' : ')', link.end);
  const name = titleOf(link.target);
  return quoteOf(line, start, close + (wiki ? 2 : 1), link.alias ?? (link.heading ? `${name}, ${link.heading}` : name));
}

export interface Mention {
  /** 1-based line in the file, and its text. */
  line: number;
  source: string;
  /** Where the words are in that line. */
  start: number;
  end: number;
}

/** Names worth looking for. Dates and single letters are everywhere and mean nothing. */
export const usefulNames = (names: string[]): string[] => [...new Set(names.map((name) => name.trim()))].filter((name) => name.length > 1 && !isDay(name) && /\p{L}/u.test(name));

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/\s+/g, '[ \\t]+');
const blank = (text: string): string => text.replace(/[^\r\n]/g, ' ');

/** Finds the names of a note as whole words, where they are not a link already. */
export function findMentions(source: string, names: string[]): Mention[] {
  const wanted = usefulNames(names).sort((a, b) => b.length - a.length);
  if (!wanted.length) return [];
  const { body } = splitFrontMatter(source);
  const front = source.slice(0, source.length - body.length);
  const text = maskCode(body)
    .replace(/!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)|<[^>\n]*>/g, blank)
    .replace(/(?:https?:\/\/|www\.|mailto:)\S+|\S+@\S+/gi, blank)
    .replace(/(?<=^|[\s(,;])#[\p{L}\p{N}_/-]+/gmu, blank);
  const words = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${wanted.map(escape).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  const lines = (blank(front) + text).split('\n');
  const original = source.split('\n');
  return lines.flatMap((line, i) =>
    [...line.matchAll(words)].flatMap((match) => {
      // "it" is not the IT department: short names must be written the same way.
      if (match[0].length < 4 && !wanted.includes(match[0])) return [];
      return { line: i + 1, source: original[i]!.replace(/\r$/, ''), start: match.index, end: match.index + match[0].length };
    }),
  );
}

/** Turns a mention into a link to `target`. Returns null when that line is not there any more. */
export function linkMention(source: string, { line, source: before, start, end }: Mention, target: string): string | null {
  const lines = source.split('\n');
  const same = (text: string | undefined): boolean => text?.replace(/\r$/, '') === before;
  const at = same(lines[line - 1]) ? line - 1 : lines.findIndex(same);
  if (at < 0) return null;
  const words = before.slice(start, end);
  const bar = before.trimStart().startsWith('|') ? '\\|' : '|';
  lines[at] = `${before.slice(0, start)}[[${words === target ? target : `${target}${bar}${words}`}]]${lines[at]!.slice(end)}`;
  return lines.join('\n');
}
