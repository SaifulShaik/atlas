import { parseNote } from '../parse.ts';
import { appendBlock } from '../tidy/thoughts.ts';

/** Where the words of a conversation are kept in the note of the day. */
export const SAID = 'Said';
export const LEARNED = 'What I learned today';

/** Adds a line at the end of a part of a note. A note without that part gets it at its end. */
export function addUnder(content: string, heading: string, line: string): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const text = content.replaceAll('\r\n', '\n');
  const { headings } = parseNote({ path: '', content: text, created: 0, modified: 0, rev: '', areas: [] });
  const at = headings.findLastIndex((one) => one.text.toLowerCase() === heading.toLowerCase());
  if (at < 0) return appendBlock(text, `## ${heading}\n\n${line}`).replaceAll('\n', eol);
  const lines = text.split('\n');
  const from = headings[at]!.line;
  let end = (headings[at + 1]?.line ?? lines.length + 1) - 1;
  while (end > from && !lines[end - 1]!.trim()) end--;
  const isList = /^\s*[-*+]\s|^\s+\S/.test(lines[end - 1]!) && end > from;
  lines.splice(end, 0, ...(isList ? [] : ['']), line, ...(lines[end]?.trim() ? [''] : []));
  return `${lines.join('\n').trimEnd()}\n`.replaceAll('\n', eol);
}
