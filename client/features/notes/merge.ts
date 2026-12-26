import { diffArrays } from 'diff';

/** One place where a text differs from another: lines [from, to) became `lines`. */
interface Edit {
  from: number;
  to: number;
  lines: string[];
}

/** Longer than this and the texts have so little in common that a comparison does not help. */
const PATIENCE = 400;

/** Null when the texts are too different to compare in a moment. */
function editsBetween(before: string[], after: string[]): Edit[] | null {
  const parts = diffArrays(before, after, { timeout: PATIENCE });
  if (!parts) return null;
  const edits: Edit[] = [];
  let line = 0;
  let open: Edit | null = null;
  for (const { value, added, removed } of parts) {
    if (!added && !removed) {
      line += value.length;
      open = null;
      continue;
    }
    if (!open) edits.push((open = { from: line, to: line, lines: [] }));
    if (added) open.lines.push(...value);
    else open.to = line += value.length;
  }
  return edits;
}

/** Two edits clash when they change the same lines, or both add something in the same place. */
const clash = (a: Edit, b: Edit): boolean => (a.from < b.to && b.from < a.to) || (a.from === a.to && b.from === b.to && a.from === b.from);

const same = (a: Edit, b: Edit): boolean => a.from === b.from && a.to === b.to && a.lines.join('\n') === b.lines.join('\n');

/**
 * Brings two versions of a note together, line by line, from the version both started with.
 * Returns null when they change the same lines in different ways: then a person has to decide.
 */
export function mergeTexts(base: string, mine: string, theirs: string): string | null {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const lines = base.split('\n');
  const ours = editsBetween(lines, mine.split('\n'));
  const others = editsBetween(lines, theirs.split('\n'));
  if (!ours || !others) return null;

  const result: string[] = [];
  let line = 0;
  while (ours.length || others.length) {
    const [a, b] = [ours[0], others[0]];
    let next: Edit;
    if (a && b && clash(a, b)) {
      if (!same(a, b)) return null;
      next = a;
      ours.shift();
      others.shift();
    } else {
      // Text added right before a changed line goes first.
      const oursFirst = !b || (a && (a.from < b.from || (a.from === b.from && a.to === a.from)));
      next = (oursFirst ? ours : others).shift()!;
    }
    result.push(...lines.slice(line, next.from), ...next.lines);
    line = next.to;
  }
  return [...result, ...lines.slice(line)].join('\n');
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** The smallest set of changes, by lines, that turns one text into the other. Keeps cursors in place. */
export function changesBetween(before: string, after: string): TextChange[] {
  if (before === after) return [];
  const old = before.split('\n');
  const edits = editsBetween(old, after.split('\n'));
  if (!edits) return [trim(before, { from: 0, to: before.length, insert: after })];
  const starts = [0];
  for (const line of old) starts.push(starts.at(-1)! + line.length + 1);
  return edits.map(({ from, to, lines }) => {
    const text = lines.join('\n');
    if (from < to && lines.length) return trim(before, { from: starts[from]!, to: starts[to]! - 1, insert: text });
    // Whole lines come or go together with one line break: the one after, or at the end of the text the one before.
    const last = to === old.length;
    if (from === to) return last ? { from: before.length, to: before.length, insert: `\n${text}` } : { from: starts[from]!, to: starts[from]!, insert: `${text}\n` };
    return { from: last ? Math.max(0, starts[from]! - 1) : starts[from]!, to: last ? before.length : starts[to]!, insert: '' };
  });
}

/** Leaves out what stays the same at both ends of a change. */
function trim(before: string, { from, to, insert }: TextChange): TextChange {
  let head = 0;
  const most = Math.min(to - from, insert.length);
  while (head < most && before[from + head] === insert[head]) head++;
  let tail = 0;
  while (tail < most - head && before[to - 1 - tail] === insert[insert.length - 1 - tail]) tail++;
  return { from: from + head, to: to - tail, insert: insert.slice(head, insert.length - tail) };
}

export interface DiffRow {
  mine: string | null;
  theirs: string | null;
  /** Lines that are the same on both sides. */
  same: boolean;
}

/** Puts two versions next to each other, line by line. */
export function sideBySide(mine: string, theirs: string): DiffRow[] {
  const left = mine.split('\n');
  const right = theirs.split('\n');
  const edits = editsBetween(left, right) ?? [{ from: 0, to: left.length, lines: right }];
  const rows: DiffRow[] = [];
  let line = 0;
  const copy = (until: number): void => {
    for (; line < until; line++) rows.push({ mine: left[line]!, theirs: left[line]!, same: true });
  };
  for (const { from, to, lines } of edits) {
    copy(from);
    for (let i = 0; i < Math.max(to - from, lines.length); i++) {
      rows.push({ mine: from + i < to ? left[from + i]! : null, theirs: lines[i] ?? null, same: false });
    }
    line = to;
  }
  copy(left.length);
  return rows;
}
