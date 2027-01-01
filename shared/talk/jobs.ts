import { readEvery, type Every } from '../cycles.ts';
import { addDays, isDay } from '../dates.ts';
import { hasCardNumber, readCurrency } from '../money.ts';
import { readTime } from '../times.ts';
import type { Coached } from './coach.ts';
import type { Report } from './research.ts';

/** A date that a job has found, to be written into the calendar. */
export interface Found {
  title: string;
  day: string;
  start: number | null;
  length: number | null;
  place: string | null;
}

/** Money that a job has found, such as in a receipt. */
export interface Payment {
  what: string;
  day: string;
  amount: number;
  currency: string | null;
  /** Set when it is paid again and again. */
  every: Every | null;
}

export function readPayments(value: unknown, today: string): Payment[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).slice(0, MOST).flatMap((one: Record<string, unknown> | null) => {
    const what = plain(one?.what, 80);
    const amount = Math.round(Number(one?.amount) * 100) / 100;
    const day = one?.day;
    if (!what || hasCardNumber(what) || !(amount > 0) || amount >= 1e6 || typeof day !== 'string' || !isDay(day) || day > addDays(today, 400) || day < addDays(today, -800)) return [];
    const key = `${day} ${amount} ${what.toLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ what, day, amount, currency: typeof one!.currency === 'string' ? readCurrency(one!.currency) : null, every: typeof one!.every === 'string' ? readEvery(one!.every) : null }];
  });
}

/** What came of a job. */
export interface JobEnd {
  answer: string;
  /** What has to be known, or allowed, before it can go on. */
  question: string;
  /** Where it stopped. */
  page: string;
  events: Found[];
  /** Money that was spent, or is paid again and again. */
  payments: Payment[];
  /** Plans of the coach. */
  coached?: Coached;
  /** What was looked up, for a note of its own. */
  report?: Report & { day: string };
  /** Files were changed, and this takes it back. */
  undo?: string;
}
export type JobEvent = { type: 'step'; text: string } | ({ type: 'done' } & JobEnd) | { type: 'problem'; text: string };

const MOST = 150;
const plain = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}[\]<>|#^]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** Dates come from web pages. Only plain words and real days get through, each once. */
export function readFound(value: unknown, today: string): Found[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).slice(0, MOST).flatMap((one: Record<string, unknown> | null) => {
    const title = plain(one?.title, 120);
    const day = one?.day;
    if (!title || typeof day !== 'string' || !isDay(day) || day < addDays(today, -200) || day > addDays(today, 800)) return [];
    const start = typeof one!.start === 'string' ? readTime(one!.start) : null;
    const key = `${day} ${start} ${title.toLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const minutes = Number(one!.minutes);
    return [{ title, day, start, length: start !== null && Number.isInteger(minutes) && minutes > 0 && minutes <= 24 * 60 ? minutes : null, place: plain(one!.place, 120) || null }];
  });
}

export function readJobEnd(value: Record<string, unknown>, today: string): JobEnd {
  const page = typeof value.page === 'string' && /^https:\/\/\S{1,2000}$/.test(value.page) ? value.page : '';
  return { answer: plain(value.answer, 1200), question: plain(value.question, 400), page, events: readFound(value.events, today), payments: readPayments(value.payments, today) };
}

/** What a job is doing, in a few words. */
export function sayStep(tool: string, input: Record<string, unknown>): string | null {
  const name = tool.replace(/^mcp__claude-in-chrome__/, '');
  if (name === tool) return onMac(tool, input);
  if (name === 'navigate') return opening(input.url);
  if (name === 'browser_batch') {
    const steps = Array.isArray(input.actions) ? (input.actions as { name?: string; input?: Record<string, unknown> }[]) : [];
    const going = steps.find((step) => step?.name === 'navigate');
    return going ? opening(going.input?.url) : 'Working on the page';
  }
  if (name === 'form_input') return 'Filling something in';
  if (name === 'computer') return input.action === 'type' ? 'Writing' : /click|key|drag/.test(String(input.action)) ? 'Working on the page' : 'Looking at the page';
  return name.startsWith('tabs') ? 'Getting Chrome ready' : 'Reading the page';
}
function onMac(tool: string, input: Record<string, unknown>): string | null {
  const file = String(input.file_path ?? '').split('/').at(-1)!.slice(0, 60);
  if (tool === 'Read') return `Reading ${file}`;
  if (tool === 'Edit' || tool === 'Write') return `Writing ${file}`;
  if (tool === 'Glob' || tool === 'Grep') return 'Looking for files';
  if (tool !== 'Bash') return null;
  const [name] = String(input.command).split(' ');
  return name === 'osascript' ? `Working in ${/application "([^"]{1,40})"/.exec(String(input.command))?.[1] ?? 'your Mac'}` : name === 'open' ? 'Opening it' : /^(?:mv|cp|mkdir|trash)$/.test(name!) ? 'Moving files' : 'Looking for files';
}
function opening(url: unknown): string {
  try {
    return `Opening ${new URL(/^https?:/.test(String(url)) ? String(url) : `https://${String(url)}`).hostname.replace(/^www\./, '')}`;
  } catch {
    return 'Going to another page';
  }
}

/** Notes whose names share words with what was said, the best ones first. A job then does not have to look for them. */
export function notesMeant(said: string, notes: Iterable<{ path: string; title: string }>, most = 12): string[] {
  const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2);
  const heard = new Set(wordsOf(said).flatMap((word) => [word, word.replace(/s$/, '')]));
  return [...notes]
    .map(({ path, title }) => {
      const words = wordsOf(title);
      const hits = words.filter((word) => heard.has(word) || heard.has(word.replace(/s$/, ''))).length;
      return { path, score: words.length ? hits + hits / words.length : 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ path }) => path);
}

const YES = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go ahead|do it|please do|go on|continue|done|i(?:'m| am) (?:signed|logged) in|signed in|logged in)\b/i;
const NO = /^(?:no|nope|nah|stop|cancel|never ?mind|forget it|don't|do not|leave it)\b/i;
/** What an answer to the question of a job means. Null when it may be about something else. */
export const readReply = (said: string): 'yes' | 'no' | null => (NO.test(said) ? 'no' : YES.test(said) ? 'yes' : null);
/** Said while a job is running. */
export const isHalt = (said: string): boolean => /^(?:(?:hey )?atlas,? )?(?:please )?(?:stop|cancel)(?: (?:it|that|the job|working|doing that))?[.!]?$/i.test(said.trim());
