import { isDay } from './dates.ts';

/** `- [ ] Call Ana due:2026-01-31` and the emoji form used by the Obsidian Tasks plugin. */
const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)( |x|X)(\]\s+)(.*)$/;
const DUE = /(?:^|\s)(?:due:\s?|📅\s?)(\d{4}-\d{2}-\d{2})(?=\s|$)/u;
const DONE = /(?:^|\s)(?:done:\s?|✅\s?)(\d{4}-\d{2}-\d{2})(?=\s|$)/u;
const HIGH = /(?:^|\s)(?:priority:high|⏫|🔺)(?=\s|$)/u;

export interface ParsedTask {
  done: boolean;
  text: string;
  due: string | null;
  doneOn: string | null;
  high: boolean;
}

export function parseTaskLine(line: string): ParsedTask | null {
  const match = TASK.exec(line);
  if (!match) return null;
  const raw = match[4]!;
  const due = DUE.exec(raw)?.[1] ?? null;
  const doneOn = DONE.exec(raw)?.[1] ?? null;
  const text = raw.replace(DUE, ' ').replace(DONE, ' ').replace(HIGH, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return {
    done: match[2] !== ' ',
    text,
    due: due && isDay(due) ? due : null,
    doneOn: doneOn && isDay(doneOn) ? doneOn : null,
    high: HIGH.test(raw),
  };
}

/** Ticks or unticks a task line and keeps its done date in step. */
export function setTaskDone(line: string, done: boolean, today: string): string {
  const match = TASK.exec(line);
  if (!match) return line;
  const rest = match[4]!.replace(DONE, '').trimEnd();
  return `${match[1]}${done ? 'x' : ' '}${match[3]}${rest}${done ? ` done:${today}` : ''}`;
}

/** Sets, changes or (with null) removes the due date of a task line. */
export function setTaskDue(line: string, due: string | null): string {
  const match = TASK.exec(line);
  if (!match) return line;
  const rest = match[4]!.replace(DUE, '').trimEnd();
  return `${match[1]}${match[2]}${match[3]}${rest}${due ? ` due:${due}` : ''}`;
}
