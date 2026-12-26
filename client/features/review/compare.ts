import { diffLines, diffWordsWithSpace } from 'diff';

export interface Piece {
  text: string;
  changed: boolean;
}

export type CompareRow =
  | { kind: 'same' | 'added' | 'removed'; pieces: Piece[]; key: string }
  /** Unchanged lines that are folded away. */
  | { kind: 'fold'; lines: string[]; key: string };

/** Unchanged lines to keep around every change. */
const AROUND = 3;
/** Below this share of common text, two lines have nothing to do with each other. */
const ALIKE = 0.35;
/** Comparing longer lines word by word takes too long to be worth it. */
const MAX_LINE = 4000;

const linesOf = (text: string): string[] => text.replace(/\n$/, '').split('\n');
const plain = (text: string): Piece[] => [{ text, changed: false }];

/** Marks the words that differ between two versions of a line. */
export function compareWords(before: string, after: string): { before: Piece[]; after: Piece[] } {
  const none = { before: plain(before), after: plain(after) };
  if (before.length > MAX_LINE || after.length > MAX_LINE) return none;
  const parts = diffWordsWithSpace(before, after);
  const common = parts.reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.trim().length), 0);
  if (common < ALIKE * Math.max(before.trim().length, after.trim().length)) return none;
  const side = (skip: 'added' | 'removed'): Piece[] =>
    parts.filter((part) => !part[skip]).map(({ value, added, removed }) => ({ text: value, changed: !!(added || removed) }));
  return { before: side('added'), after: side('removed') };
}

/** Puts two versions of a note together, line by line, and folds away long parts that stay the same. */
export function compareTexts(before: string, after: string): { rows: CompareRow[]; added: number; removed: number } {
  const [old, fresh] = [before, after].map((text) => text.replaceAll('\r\n', '\n').replace(/([^\n])$/, '$1\n'));
  const parts = diffLines(old!, fresh!, { timeout: 800 }) ?? [
    { value: old!, removed: true, added: false, count: 0 },
    { value: fresh!, added: true, removed: false, count: 0 },
  ];
  const rows: CompareRow[] = [];
  let added = 0;
  let removed = 0;
  const push = (kind: 'same' | 'added' | 'removed', pieces: Piece[]): void => void rows.push({ kind, pieces, key: String(rows.length) });

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const lines = part.value ? linesOf(part.value) : [];
    if (part.removed) {
      const next = parts[i + 1]?.added ? linesOf(parts[++i]!.value) : [];
      removed += lines.length;
      added += next.length;
      // The first removed line belongs to the first added one, and so on.
      const pairs = lines.map((line, at) => (next[at] === undefined ? null : compareWords(line, next[at])));
      lines.forEach((line, at) => push('removed', pairs[at]?.before ?? plain(line)));
      next.forEach((line, at) => push('added', pairs[at]?.after ?? plain(line)));
    } else if (part.added) {
      added += lines.length;
      for (const line of lines) push('added', plain(line));
    } else {
      const head = i === 0 ? 0 : AROUND;
      const tail = i === parts.length - 1 ? 0 : AROUND;
      const folded = lines.slice(head, lines.length - tail);
      if (folded.length <= 2) for (const line of lines) push('same', plain(line));
      else {
        for (const line of lines.slice(0, head)) push('same', plain(line));
        rows.push({ kind: 'fold', lines: folded, key: String(rows.length) });
        for (const line of lines.slice(lines.length - tail)) push('same', plain(line));
      }
    }
  }
  return { rows, added, removed };
}
