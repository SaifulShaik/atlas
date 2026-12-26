import { maskCode, plainText, splitFrontMatter } from './parse.ts';

/**
 * Open parts of a note: questions nobody answered, and headings or list items with nothing in them.
 * Templates and home notes are full of them. Filling only ever adds text. What somebody wrote stays as it is.
 */
export interface Gap {
  /** Counts from 1, from top to bottom. */
  id: number;
  /** 1-based line in the file. */
  line: number;
  /** The heading above it, or null. */
  heading: string | null;
  /** What is asked, in the words of the note. */
  asks: string;
  /** "in" fills an empty list item or quote, "under" adds below a list item, "after" adds a paragraph. */
  how: 'in' | 'under' | 'after';
  /** What a line of the answer starts with. */
  indent: string;
}

/** A question comes first and has at most a short hint after it: "Who is it for? One sentence." */
const QUESTION = /^[^.!]*\?["'’”)\]]*(?:\s+[^?]{1,40})?$/;

/** Whether a line waits for words: a question, or "We stop if:". */
export function waits(text: string): boolean {
  const plain = plainText(text).trim();
  // "Who decides what? [[Who decides what]]" has its answer.
  if (/\?[^?]*\[\[/.test(text)) return false;
  // '"Something with bells?" No, and I still see why.' says what somebody asked, and the answer.
  if (/\?["'’”]\s+\S/.test(plain)) return false;
  if (plain.length > 240 || !/\p{L}/u.test(plain)) return false;
  return QUESTION.test(plain) || /\p{L}["'’”)\]]*:$/u.test(plain);
}

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])(?:(\s+)(.*))?$/;
const TICKBOX = /^\[[ xX>-]\](?:\s|$)/;
const QUOTE = /^\s*>/;
const blank = (line: string | undefined): boolean => !line?.trim();

interface Line {
  kind: 'blank' | 'heading' | 'item' | 'task' | 'quote' | 'text' | 'other';
  text: string;
  /** Level of a heading, or how far a list item is moved in. */
  depth: number;
  /** Where the text of a list item begins. */
  inside: number;
}

function readLine(line: string): Line {
  const plain = { text: line.trim(), depth: 0, inside: 0 };
  if (blank(line)) return { ...plain, kind: 'blank' };
  const heading = HEADING.exec(line);
  if (heading) return { ...plain, kind: 'heading', text: heading[2]!, depth: heading[1]!.length };
  const item = ITEM.exec(line);
  if (item && !/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
    const [, before = '', mark = '', space = ' ', text = ''] = item;
    return { kind: TICKBOX.test(text) ? 'task' : 'item', text: text.trim(), depth: before.length, inside: before.length + mark.length + Math.min(space.length, 4) };
  }
  if (QUOTE.test(line)) return { ...plain, kind: 'quote', text: line.replace(QUOTE, '').trim() };
  return { ...plain, kind: /^\s*(?:\||<|(?:[-*_]\s*){3,}$)/.test(line) ? 'other' : 'text' };
}

export interface GapOptions {
  /** In a playbook the numbered steps are what there is to do, and nothing else counts. */
  playbook?: boolean;
}

/** Finds what is still open in a note. */
export function findGaps(source: string, { playbook = false }: GapOptions = {}): Gap[] {
  const front = splitFrontMatter(source);
  const lines = maskCode(front.body).replaceAll('\r', '').split('\n').map(readLine);
  const written = front.body.replaceAll('\r', '').split('\n');
  const after = (at: number): number => {
    let next = at + 1;
    while (lines[next]?.kind === 'blank') next++;
    return next;
  };
  const gaps: Gap[] = [];
  const all = !playbook;
  let heading: Line | null = null;
  const add = (at: number, asks: string, how: Gap['how'], indent = ''): void => {
    gaps.push({ id: gaps.length + 1, line: at + 1 + front.lines, heading: heading && plainText(heading.text), asks: plainText(asks).slice(0, 300), how, indent });
  };

  lines.forEach((line, at) => {
    // What is only blank after code was taken out is not empty.
    if (line.kind === 'blank' && !blank(written[at])) return;
    const next = lines[after(at)];
    const ends = !next || (next.kind === 'heading' && (!heading || next.depth <= heading.depth || line.kind !== 'heading'));
    if (line.kind === 'heading') {
      heading = line;
      const onlyCode = written.slice(at + 1, after(at)).some((one) => !blank(one));
      if ((!next || (next.kind === 'heading' && next.depth <= line.depth)) && !onlyCode && all) add(at, line.text, 'after');
      return;
    }
    if (line.kind === 'item') {
      const direct = lines[at + 1];
      const answered = (direct && direct.kind !== 'blank' && direct.kind !== 'heading' && indentOf(written[at + 1]!) > line.depth) || (next && next.kind !== 'heading' && indentOf(written[after(at)]!) > line.depth);
      if (!line.text) {
        // A list with one empty line in it is one gap. A list that has begun is none.
        if (all && !answered && !neighbours(lines, at).some(({ text }) => text) && lines[at - 1]?.kind !== 'item') add(at, heading?.text ?? textBefore(lines, at), 'in', ' '.repeat(line.inside));
      } else if (!answered && (playbook ? line.depth === 0 && /^\d/.test(written[at]!) : waits(line.text))) add(at, line.text, 'under', ' '.repeat(line.inside));
      return;
    }
    if (playbook) return;
    if (line.kind === 'quote' && !line.text && lines[at - 1]?.kind !== 'quote' && lines[at + 1]?.kind !== 'quote') add(at, heading?.text ?? textBefore(lines, at), 'in', '> ');
    if (line.kind !== 'text' || !waits(line.text)) return;
    const alone = lines[at - 1]?.kind !== 'text' && lines[at + 1]?.kind !== 'text';
    // The next question counts as the end of this one.
    if (alone && (ends || (next.kind === 'text' && line.text.includes('?') && waits(next.text)))) add(at, line.text, 'after');
  });
  return gaps;
}

const indentOf = (line: string): number => /^\s*/.exec(line)![0].length;

/** The other items of the same list. */
function neighbours(lines: Line[], at: number): Line[] {
  const found: Line[] = [];
  for (const step of [-1, 1]) for (let i = at + step; lines[i] && lines[i]!.kind === 'item'; i += step) if (lines[i]!.depth === lines[at]!.depth) found.push(lines[i]!);
  return found;
}

/** The last words before a line, for a list without a heading. */
function textBefore(lines: Line[], at: number): string {
  for (let i = at - 1; i >= 0; i--) if (lines[i]!.text) return lines[i]!.text;
  return '';
}

/** Puts answers into the open parts, by their id. Every line that has words in it stays as it was. */
export function fillGaps(source: string, answers: Map<number, string>, options: GapOptions = {}): string {
  const end = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  // From the bottom up, so the lines above keep their numbers.
  for (const { id, line, how, indent } of findGaps(source, options).reverse()) {
    const answer = answers.get(id)?.replaceAll('\r', '').trim().split('\n');
    if (!answer?.[0]) continue;
    const moved = answer.map((text) => (text.trim() ? indent + text.trimEnd() : indent.trimEnd()));
    if (how === 'in') lines.splice(line - 1, 1, `${lines[line - 1]!.trimEnd()} ${answer[0]}`, ...moved.slice(1));
    else if (how === 'under') lines.splice(line, 0, ...moved.map((text, i) => (i === 0 ? `${indent}- ${text.trim()}` : `  ${text}`)));
    else lines.splice(line, 0, '', ...moved, ...(blank(lines[line]) ? [] : ['']));
  }
  return lines.join(end);
}
