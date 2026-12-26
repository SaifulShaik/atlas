import type { Task } from '../types.ts';
import { addDays, fromDay, parseDay, toDay } from '../dates.ts';
import { plainText, splitFrontMatter } from '../parse.ts';
import { safeTitle, titleOf } from '../paths.ts';
import { parseTaskLine, setTaskDue } from '../tasks.ts';

export interface Thought {
  /** Safe as a file name. */
  title: string;
  content: string;
}

const tidyLines = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
const BULLET = /^(?:[-*+•–]|\d{1,3}[.)])\s+/;
const LONGEST_NAME = 80;

/** Cuts a long first line at the end of a sentence, a clause or at least a word. */
function shorten(text: string): string {
  if (text.length <= LONGEST_NAME) return text;
  const start = text.slice(0, LONGEST_NAME);
  const cut = [/^.{15,}?[.!?](?=\s)/, /^.{25,}(?=[,;:–—]\s)/, /^.*(?=\s)/].map((pattern) => pattern.exec(start)?.[0]).find(Boolean);
  return cut ?? start;
}

/** Makes a note out of typed text. The first line gives the name, and no word gets lost on the way. */
export function readThought(text: string): Thought {
  const whole = tidyLines(text);
  const { body } = splitFrontMatter(whole);
  const lines = body.trim().split('\n');
  const first = lines[0] ?? '';
  const name = plainText(first.replace(/^#{1,6}\s+/, '')).trim();
  const picture = /!\[\[([^\]|]+)/.exec(first)?.[1];
  const title = safeTitle(shorten(name || (picture ? titleOf(picture).replace(/\.\w+$/, '') : '')));
  const rest = lines.slice(1).join('\n').trim();
  // The first line stays in the text when it is everything there is, or when the name had to leave something out.
  const covered = title === first.replace(/^#{1,6}\s+/, '').trim() && rest && body === whole;
  return { title, content: `${covered ? rest : whole}\n` };
}

/**
 * Takes a brain dump apart: a list, paragraphs, or a few short lines. Lines that belong to a list item stay with it.
 * Returns one piece when it looks like a single note.
 */
export function splitThoughts(text: string): string[] {
  const whole = tidyLines(text);
  const one = [whole];
  if (!whole || /^(?:---$|#{1,6}\s|```|~~~|\|)/m.test(whole)) return one;
  const lines = whole.split('\n');
  const bullets = lines.filter((line) => BULLET.test(line)).length;
  if (bullets > 1 && BULLET.test(whole)) {
    const items: string[] = [];
    let after = false;
    for (const line of lines) {
      if (BULLET.test(line)) items.push(line.replace(BULLET, ''));
      else if (!line) after = true;
      else if (after && !/^\s/.test(line)) items.push(line);
      else items.push(`${items.pop() ?? ''}\n${line.replace(/^(?:\t| {1,4})/, '')}`);
      if (line) after = false;
    }
    return items;
  }
  const blocks = whole.split(/\n\s*\n/);
  // A short line above full sentences is a title with its text.
  const isNamed = blocks[0]!.length <= 60 && !/[.!?]$/.test(blocks[0]!) && blocks.slice(1).every((block) => /[.!?)]$/.test(block) || block.includes('\n'));
  if (blocks.length > 2) return isNamed ? one : blocks;
  if (blocks.length === 1 && lines.length > 2 && !lines[0]!.endsWith(':')) {
    // Lines of nearly the same length are one text that was broken by an email program.
    const lengths = lines.map((line) => line.length).sort((a, b) => a - b);
    if (lengths[lengths.length >> 1]! <= 55 && lengths.at(-1)! <= 140 && lines.every((line) => !/^\s/.test(line) && !BULLET.test(line))) return lines;
  }
  return one;
}

export type NewTask = Pick<Task, 'text' | 'due' | 'high'>;

const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NUMBERS: Record<string, string> = { a: '1', an: '1', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6' };

const WEEKDAY = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)? ${MONTH}(?: \\d{4})?|${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)`;
const SOON = `(?:today|tonight|tomorrow|next week|in (?:\\d{1,3}|${Object.keys(NUMBERS).join('|')}) (?:day|week)s?)`;
const WHEN = `(?:${SOON}|${DATE}|(?:next |this )?${WEEKDAY})`;
const BY = '(?:on|by|due|until|till|before|for)';
const CLOCK = '(?: at)? \\d{1,2}(?::\\d{2} ?(?:am|pm)?| ?(?:am|pm))';
/** "every friday" and "black friday" are not a day to be done by. */
const NOT_AFTER = '(?<!\\b(?:every|each|last|past|since|black|good|cyber|easter) )';

/** Where people put the day, best place first. Each keeps the text before and after it. */
const PLACES = [
  new RegExp(`^(.*?)(?:^|[\\s,]+)(?:${BY} )?${NOT_AFTER}(${WHEN})(${CLOCK})?[.!]?$`, 'i'),
  new RegExp(`^()(${SOON}|(?:on )?${WEEKDAY}(?=[,:]))[,:]?(\\s.+)$`, 'i'),
  new RegExp(`^(.*?)\\s(?:on|by|due|until|till|before) ${NOT_AFTER}(${WHEN})(?=[\\s,])(.*)$`, 'i'),
  new RegExp(`^(.*?)\\s(today|tomorrow)(\\s.*)$`, 'i'),
];

/** Reads a day in everyday words, also "next friday", "5 jan" and "in two weeks". */
export function readDay(words: string, today: string): string | null {
  const text = words.trim().toLowerCase().replace(/^on /, '').replace(/^this /, '').replace('tonight', 'today').replace(/^in (an?|one|two|three|four|five|six) /, (_, word: string) => `in ${NUMBERS[word]} `);
  const next = new RegExp(`^next (${WEEKDAY})$`).exec(text)?.[1];
  if (next) {
    // The one in the week after this one. Weeks start on Monday.
    const monday = addDays(today, -((fromDay(today).getDay() + 6) % 7));
    return addDays(monday, 7 + DAY_NAMES.findIndex((name) => name.startsWith(next.slice(0, 3))));
  }
  const date = new RegExp(`^(?:(\\d{1,2})(?:st|nd|rd|th)? (${MONTH})|(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?)(?:,? (\\d{4}))?$`).exec(text);
  if (date) {
    const day = Number(date[1] ?? date[4]);
    const month = MONTHS.indexOf((date[2] ?? date[3]!).slice(0, 3));
    const year = Number(date[5] ?? today.slice(0, 4));
    const found = new Date(year, month, day);
    if (found.getMonth() !== month) return null;
    // Without a year, a date that is long gone means the next one.
    return !date[5] && toDay(found) < addDays(today, -31) ? toDay(new Date(year + 1, month, day)) : toDay(found);
  }
  return parseDay(new RegExp(`^${WEEKDAY}$`).test(text) ? text.slice(0, 3) : text, today);
}

/** Reads "send invoice to Ana tomorrow" as a task. The words for the day leave the text. */
export function readTask(input: string, today: string): NewTask {
  const line = input.trim().replace(/^(?:[-*+]\s+)?(?:\[[ xX]?\]\s*)?/, '').replace(/\s+/g, ' ');
  const { text, due, high } = parseTaskLine(`- [ ] ${line}`) ?? { text: line, due: null, high: false };
  if (due) return { text, due, high };
  for (const place of PLACES) {
    const found = place.exec(text);
    if (!found) continue;
    const day = readDay(found[2]!, today);
    const rest = `${found[1]}${found[3] ? ` ${found[3].trim()}` : ''}`.replace(/\s+([,.])/g, '$1').replace(/[\s,]+$/, '').trim();
    if (day && rest) return { text: rest, due: day, high };
  }
  return { text, due: null, high };
}

export const taskLine = ({ text, due, high }: NewTask): string => `- [ ] ${text}${high ? ' priority:high' : ''}${due ? ` due:${due}` : ''}`;

const EMPTY_BOX = /^\s*[-*+]\s+\[ \]\s*$/;
export const isTaskLine = (line: string): boolean => parseTaskLine(line) !== null;

/** Gives every open task in a text its day, when the words name one. */
export const dateTasks = (text: string, today: string): string =>
  text
    .split('\n')
    .map((line) => {
      const task = parseTaskLine(line);
      if (!task || task.done || task.due) return line;
      const read = readTask(task.text, today);
      return read.due ? setTaskDue(line.replace(task.text, read.text), read.due) : line;
    })
    .join('\n');

/** Puts task lines where the note already keeps its tasks, or at the end. */
export function insertTasks(source: string, tasks: string): string {
  const lines = source.split('\n');
  const { lines: start } = splitFrontMatter(source);
  const empty = lines.findIndex((line, i) => i >= start && EMPTY_BOX.test(line));
  if (empty >= 0) return lines.toSpliced(empty, 1, ...tasks.split('\n')).join('\n');
  const first = lines.findIndex((line, i) => i >= start && isTaskLine(line));
  if (first < 0) return appendBlock(source, tasks);
  // The end of that list: more tasks and the lines that belong to them.
  let last = first;
  while (last + 1 < lines.length && (isTaskLine(lines[last + 1]!) || /^\s+\S/.test(lines[last + 1]!))) last++;
  return lines.toSpliced(last + 1, 0, ...tasks.split('\n')).join('\n');
}

export const appendBlock = (source: string, block: string): string => `${source.trimEnd()}${source.trim() ? '\n\n' : ''}${block.trim()}\n`;
