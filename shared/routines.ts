import type { NoteMeta, NotePath, RoutineLine, Settings } from './types.ts';
import { daysBetween } from './dates.ts';
import { plainText, routineLines, splitFrontMatter } from './parse.ts';
import { dayOf, isOfType } from './records.ts';
import { DAY_LIST, daysText, EVERY_DAY, inWeekOrder, readDays, weekdayOf, type Weekday } from './repeats.ts';
import { clock, lengthTo, readLength, TIME, timeFrom } from './times.ts';

/** A step is done at its time, a rule holds all day, and something to take is taken. */
export type StepKind = 'step' | 'rule' | 'take';

/** What one line says: "06:10-06:40 Run outside (15 min) on weekdays". */
export interface StepText {
  /** Minutes since midnight. */
  start: number | null;
  length: number | null;
  name: string;
  /** How much, in the founder's own words: "50 pages". */
  amount: string | null;
  days: Weekday[];
}

export interface Step extends StepText {
  path: NotePath;
  /** 1-based line in the file, and the text there, to find it again. */
  line: number;
  raw: string;
  kind: StepKind;
}

/** What somebody does on certain days. One note each, with `type: routine` at its top and a list in its text. */
export interface Routine {
  path: NotePath;
  title: string;
  /** Without a first day it has always counted. */
  starts: string | null;
  ends: string | null;
  steps: Step[];
}

const LEAD = new RegExp(String.raw`^${TIME}(?:\s*(?:-|–|to\b|until\b)\s*${TIME})?`, 'i');
const LENGTH = /^[\s,|·]+((?:\d{1,2}\s*(?:h|hrs?|hours?)\b\.?)?\s*(?:\d{1,3}\s*(?:m|mins?|minutes?)\b\.?)?)\s*[,|:·]/i;
// "Walk in the sun" is no Sunday, so days need "on", a comma or a bar in front of them.
const DAYS = new RegExp(String.raw`(?:(?:\s+on\s+|\s*[,|·]\s*(?:on\s+)?)(${DAY_LIST}|daily|every ?day|weekdays?|weekends?)|\s+(every ?day|weekdays|weekends))\.?$`, 'i');
const AMOUNT = /^(.*\S)\s*\(([^()]+)\)$/;

/** Reads a line. Whatever makes no sense stays in the name. */
export function readStep(line: string): StepText {
  let text = line.replace(/^\[[ xX]\]\s+/, '').trim();
  const step: StepText = { start: null, length: null, name: '', amount: null, days: EVERY_DAY };
  const lead = LEAD.exec(text);
  const start = lead && timeFrom(lead.slice(1, 7));
  if (lead && start !== null) {
    step.start = start;
    text = text.slice(lead[0].length);
    const end = timeFrom(lead.slice(7, 13));
    const length = LENGTH.exec(text);
    if (lead.slice(7, 13).some(Boolean) && end !== null) step.length = lengthTo(start, end) || null;
    else if (length && readLength(length[1]!)) {
      step.length = readLength(length[1]!);
      text = text.slice(length[0].length);
    }
    text = text.replace(/^[\s,:|·–-]+/, '');
  }
  // The amount can stand before or after the days.
  let said = false;
  for (let i = 0; i < 2; i++) {
    const days = said ? null : DAYS.exec(text);
    const read = days && days.index > 0 ? readDays((days[1] ?? days[2])!) : null;
    if (read) {
      step.days = read;
      said = true;
      text = text.slice(0, days!.index);
    }
    const amount = step.amount === null ? AMOUNT.exec(text) : null;
    if (amount) [text, step.amount] = [amount[1]!, amount[2]!.trim()];
  }
  step.name = plainText(text).trim();
  return step;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Writes a line that `readStep` reads the same way. */
export function writeStep({ start, length, name, amount, days }: StepText): string {
  const time = start === null ? '' : `${clock(start)}${length === null ? '' : `-${clock(start + length)}`} `;
  const text = `${time}${oneLine(name)}${amount && oneLine(amount) ? ` (${oneLine(amount).replace(/[()]/g, '')})` : ''}`;
  const on = days.length === EVERY_DAY.length ? '' : ` on ${daysText(days)}`;
  // A name such as "Ring Ana on Mon" would read as a day, so the days are said.
  return `${text}${on || (readStep(text).days === EVERY_DAY ? '' : ' every day')}`;
}

/** Why a step cannot be written like this, or null. */
export function stepProblem(step: StepText): string | null {
  if (!oneLine(step.name)) return 'Give the step a name.';
  if (!step.days.length) return 'Choose at least one day.';
  const read = readStep(writeStep(step));
  return read.start === step.start && read.length === step.length && daysText(read.days) === daysText(step.days) && read.name ? null : 'Write the name without a time or a day in it.';
}

/** Rules and things to take stand under headings of their own. Everything else is a step. */
export function kindOf(part: string): StepKind {
  if (/\brules?\b/i.test(part)) return 'rule';
  return /\b(?:to )?take\b/i.test(part) ? 'take' : 'step';
}

export const PARTS: Record<StepKind, string> = { step: 'Steps', rule: 'Rules', take: 'To take' };

const toStep = (path: NotePath, { line, text, part }: RoutineLine): Step => ({ ...readStep(text), path, line, raw: text, kind: kindOf(part) });

export const readRoutines = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): Routine[] =>
  [...notes]
    .filter((note) => isOfType(note, 'routine', settings))
    .map(({ path, title, props, routine = [] }) => ({
      path,
      title,
      starts: dayOf(props, 'starts', 'start'),
      ends: dayOf(props, 'ends', 'end'),
      steps: routine.map((line) => toStep(path, line)).filter(({ name }) => name),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

/** Whether it counts on this day. */
export const isActive = ({ starts, ends }: Routine, day: string): boolean => (starts === null || day >= starts) && (ends === null || day <= ends);

/** Days until it starts. Null once it has started. */
export const startsIn = ({ starts }: Routine, today: string): number | null => (starts !== null && starts > today ? daysBetween(today, starts) : null);

const byTime = (a: Step, b: Step): number => (a.start ?? -1) - (b.start ?? -1);

/** Everything to do on a day, what has no time first. */
export function stepsOn(routines: Routine[], day: string): Step[] {
  const weekday = weekdayOf(day);
  return routines.filter((routine) => isActive(routine, day)).flatMap(({ steps }) => steps.filter(({ days }) => days.includes(weekday))).sort(byTime);
}

/** The step somebody means by some words of its name. */
export function stepNamed<T extends StepText>(steps: T[], words: string): T | null {
  const wanted = oneLine(words).toLowerCase();
  if (!wanted) return null;
  const names = steps.map((step) => [step, step.name.toLowerCase()] as const);
  for (const fits of [(name: string) => name === wanted, (name: string) => name.startsWith(wanted), (name: string) => name.includes(wanted)]) {
    const found = names.filter(([, name]) => fits(name));
    if (found.length === 1) return found[0]![0];
    // Two that fit equally well are a question, not an answer.
    if (found.length) return null;
  }
  return null;
}

/* ---------- Changing the note ---------- */

/** The lines of a step: its own and what is written below it, further in. */
interface Block {
  at: number;
  end: number;
  line: RoutineLine;
}

function blocksOf(lines: string[], content: string): Block[] {
  const { body, lines: start } = splitFrontMatter(content);
  return routineLines(body, start).map((line) => {
    let end = line.line;
    while (end < lines.length && /^(?: {2,}|\t)\S/.test(lines[end]!)) end++;
    return { at: line.line - 1, end, line };
  });
}

/** Finds a step again, also when lines were added above it. */
function blockOf(blocks: Block[], { line, raw }: Pick<Step, 'line' | 'raw'>): number {
  const here = blocks.findIndex((block) => block.line.line === line && block.line.text === raw);
  if (here >= 0) return here;
  const same = blocks.flatMap((block, i) => (block.line.text === raw ? [i] : []));
  if (same.length !== 1) throw new Error('This step was changed somewhere else. Look at it again.');
  return same[0]!;
}

const open = (content: string): { lines: string[]; blocks: Block[]; close: (lines: string[]) => string } => {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const text = content.replaceAll('\r\n', '\n');
  const lines = text.split('\n');
  return { lines, blocks: blocksOf(lines, text), close: (next) => next.join(eol) };
};

/** Adds a step under the heading for its kind, which is added when it is missing. */
export function addStep(content: string, step: StepText, kind: StepKind = 'step'): string {
  const { lines, blocks, close } = open(content);
  const text = `- ${writeStep(step)}`;
  const last = blocks.findLast(({ line }) => kindOf(line.part) === kind);
  if (last) return close(lines.toSpliced(last.end, 0, text));
  const heading = lines.findIndex((line) => /^#{1,6}\s/.test(line) && line.replace(/^#+\s+/, '').trim().toLowerCase() === PARTS[kind].toLowerCase());
  if (heading >= 0) return close(lines.toSpliced(heading + 1, 0, '', text));
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return close([...lines, ...(lines.length ? [''] : []), `## ${PARTS[kind]}`, '', text, '']);
}

/** Writes a step anew. The mark in front of it and what is written below it stay. */
export function changeStep(content: string, step: Pick<Step, 'line' | 'raw'>, next: StepText): string {
  const { lines, blocks, close } = open(content);
  const { at, line } = blocks[blockOf(blocks, step)]!;
  const old = lines[at]!;
  return close(lines.with(at, `${old.slice(0, old.lastIndexOf(line.text))}${writeStep(next)}`));
}

export function removeStep(content: string, step: Pick<Step, 'line' | 'raw'>): string {
  const { lines, blocks, close } = open(content);
  const { at, end } = blocks[blockOf(blocks, step)]!;
  return close(lines.toSpliced(at, end - at));
}

/** Changes places with the step before or after it, under the same heading. */
export function moveStep(content: string, step: Pick<Step, 'line' | 'raw'>, by: -1 | 1): string {
  const { lines, blocks, close } = open(content);
  const from = blockOf(blocks, step);
  const other = blocks[from + by];
  if (!other || other.line.part !== blocks[from]!.line.part) return content;
  const [a, b] = by < 0 ? [other, blocks[from]!] : [blocks[from]!, other];
  return close([...lines.slice(0, a.at), ...lines.slice(b.at, b.end), ...lines.slice(a.end, b.at), ...lines.slice(a.at, a.end), ...lines.slice(b.end)]);
}

/** What is done on one day of the week is also done on others. Nothing is taken away there. */
export function copyDay(content: string, from: Weekday, to: Weekday[]): string {
  const { lines, blocks, close } = open(content);
  for (const { at, line } of blocks) {
    const step = readStep(line.text);
    if (!step.days.includes(from)) continue;
    const days = inWeekOrder([...step.days, ...to]);
    if (days.length === step.days.length) continue;
    const old = lines[at]!;
    lines[at] = `${old.slice(0, old.lastIndexOf(line.text))}${withDays(line.text, days)}`;
  }
  return close(lines);
}

/** Changes only the days, so that links and stars in a name stay. */
function withDays(text: string, days: Weekday[]): string {
  const found = DAYS.exec(text);
  const without = found && found.index > 0 ? text.slice(0, found.index) : text;
  return days.length === EVERY_DAY.length ? without : `${without} on ${daysText(days)}`;
}

/** Whether two steps have the same name, so that only the time tells them apart. */
const isTwin = (step: StepText, steps: StepText[]): boolean => steps.filter(({ name }) => name.toLowerCase() === step.name.toLowerCase()).length > 1;

/** Tells steps apart, also after one got a new time. */
export const stepKey = (step: StepText, steps: StepText[]): string => `${step.name.toLowerCase()}${isTwin(step, steps) && step.start !== null ? `@${clock(step.start)}` : ''}`;

