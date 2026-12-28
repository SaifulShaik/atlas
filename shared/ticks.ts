import type { NoteMeta, Settings } from './types.ts';
import { addDays, isDay } from './dates.ts';
import { parseNote } from './parse.ts';
import { dirname, titleOf } from './paths.ts';
import { EVERY_DAY, weekdayOf } from './repeats.ts';
import { isActive, readStep, stepKey, writeStep, type Routine, type Step, type StepText } from './routines.ts';

/** What was done stands under this heading in the note of the day. */
export const TICKS = 'Routine';

type Read = Pick<NoteMeta, 'headings' | 'tasks'>;

interface Tick {
  line: number;
  text: string;
  done: boolean;
}

function ticksOf({ headings, tasks }: Read): Tick[] {
  const isUnder = (line: number): boolean => headings.findLast((heading) => heading.line < line)?.text.toLowerCase() === TICKS.toLowerCase();
  return tasks.filter(({ line }) => isUnder(line));
}

/** The step a line is about. Somebody may have written more behind its name: "Run outside: with Ana". */
function stepOf<T extends StepText>(text: string, steps: T[]): T | null {
  const { name, start } = readStep(text);
  const said = name.toLowerCase();
  const fits = steps.filter((step) => {
    const own = step.name.toLowerCase();
    return said === own || (said.startsWith(own) && /^\s*[:,;–—-]/.test(said.slice(own.length)));
  });
  const longest = Math.max(...fits.map((step) => step.name.length));
  const best = fits.filter((step) => step.name.length === longest);
  return best.length > 1 ? (best.find((step) => step.start === start) ?? null) : (best[0] ?? null);
}

/** Keys of the steps that are ticked in the note of a day. `steps` are all there are, so that twins stay apart. */
export function doneOn(note: Read | undefined, steps: StepText[]): Set<string> {
  const done = note ? ticksOf(note).filter((tick) => tick.done) : [];
  return new Set(done.flatMap(({ text }) => {
    const step = stepOf(text, steps);
    return step ? [stepKey(step, steps)] : [];
  }));
}

/** The line in the note of the day. The days of the week say nothing there. */
const tickText = (step: StepText): string => writeStep({ ...step, days: EVERY_DAY });

/**
 * Ticks a step in the text of a note, or takes the tick away. Doing it twice changes nothing the second time.
 * A line with more words than Atlas wrote stays, without its tick.
 */
export function setTick(content: string, step: StepText, steps: StepText[], done: boolean): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const text = content.replaceAll('\r\n', '\n');
  const note = parseNote({ path: '', content: text, created: 0, modified: 0, rev: '', areas: [] });
  const key = stepKey(step, steps);
  const own = ticksOf(note).filter((tick) => {
    const found = stepOf(tick.text, steps);
    return found !== null && stepKey(found, steps) === key;
  });
  const lines = text.split('\n');
  const box = (line: number, mark: string): void => void (lines[line - 1] = lines[line - 1]!.replace(/\[[ xX]\]/, `[${mark}]`));
  if (done) {
    if (own.some((tick) => tick.done)) return content;
    if (own[0]) box(own[0].line, 'x');
    else insertTick(lines, note, `- [x] ${tickText(step)}`);
  } else {
    if (!own.some((tick) => tick.done)) return content;
    for (const tick of own.filter((one) => one.done).toReversed()) {
      if (lines[tick.line - 1]!.replace(/^\s*[-*+]\s+\[[xX]\]\s+/, '').trim() === tickText(step)) lines.splice(tick.line - 1, 1);
      else box(tick.line, ' ');
    }
  }
  return lines.join(eol);
}

function insertTick(lines: string[], note: Read, line: string): void {
  const last = ticksOf(note).at(-1);
  if (last) {
    lines.splice(last.line, 0, line);
    return;
  }
  const heading = note.headings.findLast(({ text }) => text.toLowerCase() === TICKS.toLowerCase());
  if (heading) {
    // The first line after the heading, or after the empty line below it.
    const gap = lines[heading.line]?.trim() === '' && heading.line < lines.length;
    lines.splice(heading.line, gap ? 1 : 0, '', line, ...(lines[heading.line + 1]?.trim() ? [''] : []));
    return;
  }
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  lines.push(...(lines.length ? [''] : []), `## ${TICKS}`, '', line, '');
}

/** What was done on each day that has a note, by day. */
export function ticksByDay(notes: Iterable<NoteMeta>, routines: Routine[], { folders }: Pick<Settings, 'folders'>): Map<string, Set<string>> {
  const steps = routines.flatMap((routine) => routine.steps);
  const days = new Map<string, Set<string>>();
  if (!steps.length) return days;
  for (const note of notes) {
    const day = titleOf(note.path);
    if (dirname(note.path) !== folders.daily || !isDay(day) || !note.tasks.length) continue;
    const done = doneOn(note, steps);
    if (done.size) days.set(day, done);
  }
  return days;
}

export interface StepRecord {
  /** Days it was done in the last four weeks, and days it was due. Today counts once it is done. */
  kept: number;
  due: number;
  /** Days in a row until now, without those it is not due. */
  run: number;
  /** The last day it was due and not done, within the four weeks. */
  missed: string | null;
}

const FOUR_WEEKS = 28;

/** How a step went. It counts from the first day it was ever done, so a new step starts without missed days. */
export function recordOf(step: Step, routine: Routine, steps: StepText[], days: ReadonlyMap<string, ReadonlySet<string>>, today: string): StepRecord {
  const key = stepKey(step, steps);
  const isDone = (day: string): boolean => days.get(day)?.has(key) ?? false;
  const isDue = (day: string): boolean => isActive(routine, day) && step.days.includes(weekdayOf(day));
  let first = today;
  for (const [day, done] of days) if (day < first && done.has(key) && isDue(day)) first = day;
  const record: StepRecord = { kept: 0, due: 0, run: 0, missed: null };
  const from = addDays(today, 1 - FOUR_WEEKS);
  let running = true;
  for (let day = today; day >= first && (running || day >= from); day = addDays(day, -1)) {
    const done = isDone(day);
    if (!isDue(day) || (day === today && !done)) continue;
    if (day >= from) {
      record.due++;
      if (done) record.kept++;
      else record.missed ??= day;
    }
    running &&= done;
    if (running) record.run++;
  }
  return record;
}
