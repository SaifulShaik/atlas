import type { AreaId, NotePath, Settings } from '../types.ts';
import { readEvery, type Every } from '../cycles.ts';
import { addDays, isDay } from '../dates.ts';
import type { Severity } from '../defects.ts';
import { asFact, LONGEST_FACT } from '../memory.ts';
import { hasCardNumber, readCurrency } from '../money.ts';
import { inFolder, isReserved, safeTitle } from '../paths.ts';
import { EVERY_DAY, readDays, readRepeat, type Repeat, type Weekday } from '../repeats.ts';
import { stepNamed, type Step, type StepKind, type StepText } from '../routines.ts';
import { readDay } from '../tidy/thoughts.ts';
import { readTime } from '../times.ts';
import { categoryOf, readCategory, type ExpenseText } from '../expenses.ts';
import type { Logged } from '../training.ts';
import { capital } from './fast.ts';
import { isNumberSaid, isSaid, isTimeSaid } from './words.ts';

/** Where a new note goes. `isNew` says that the folder has to be made first. */
export interface Spot {
  folder: string;
  isNew: boolean;
}

/** One thing to save. These are all there are, and none of them can change or remove what the person wrote. */
export type Item =
  | { do: 'task'; text: string; due: string | null }
  | { do: 'event'; title: string; day: string; start: number | null; length: number | null; place: string | null; people: string[]; meeting: boolean; repeat: Repeat | null }
  | { do: 'step'; step: StepText; kind: StepKind }
  | { do: 'tick'; step: Step }
  | { do: 'note'; title: string; text: string; spot: Spot }
  | { do: 'add'; note: NotePath; text: string }
  /** Something that stays true about them. */
  | { do: 'remember'; text: string }
  /** Goes into the note of today. */
  | { do: 'learned'; text: string }
  | { do: 'folder'; spot: Spot }
  | { do: 'defect'; title: string; area: AreaId | null; severity: Severity; next: string | null }
  | { do: 'spent'; expense: ExpenseText }
  /** What was lifted, or done with the own weight. */
  | { do: 'sets'; logged: Logged }
  | { do: 'subscription'; name: string; price: number | null; currency: string | null; every: Every | null; next: string | null };

/** What an item is checked against. */
export interface Ground {
  today: string;
  /** What the person said in this turn. */
  said: string;
  /** What they said earlier in this conversation. "Put it on Friday" is about that. */
  before: string;
  settings: Pick<Settings, 'areas' | 'folders'>;
  folders: string[];
  steps: Step[];
  /** What somebody pays with when they only say "dollars". */
  currency?: string | null;
  /** The note with this name, or null. Never one of the templates. */
  noteNamed: (title: string) => NotePath | null;
}

type Loose = Record<string, unknown>;

const LONGEST = 4000;
/** Marks that would make something else out of plain words: links, pictures, addresses, HTML, properties. */
const MARKS = /\]\(|!\[|\[\[|https?:|<[a-z!/]|^---/im;

/** One line of plain words, or null. */
const line = (value: unknown, most = 120): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return text && text.length <= most && !MARKS.test(text) && !hasCardNumber(text) ? text : null;
};
/** Several lines. Headings and checkboxes would change how a note is read. */
const lines = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > LONGEST || MARKS.test(value) || hasCardNumber(value)) return null;
  const text = value.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/^ ?(?:#+ |[-*+] \[.\] )/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return text || null;
};
const whole = (value: unknown, most: number): number | null => (Number.isInteger(value) && Number(value) > 0 && Number(value) <= most ? Number(value) : null);

function dayOf(value: unknown, today: string): string | null {
  if (typeof value !== 'string') return null;
  const day = isDay(value) ? value : readDay(value, today);
  return day && day >= today && day <= addDays(today, 800) ? day : null;
}

/** The name of a new note. */
const nameOf = (text: string): string => {
  const title = safeTitle(capital(text));
  return isReserved(title) ? `${title} note` : title;
};
/** Without a name of its own, a text gets its first words. */
const firstWords = (text: string): string => nameOf(text.split('\n')[0]!.split(' ').slice(0, 8).join(' '));

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A folder by its path, its name or the name of its area. */
function folderNamed(name: string, { settings, folders }: Ground): string | null {
  const area = settings.areas.find((one) => same(one.name, name) || same(one.folder, name) || same(one.id, name));
  if (area) return area.folder;
  const usable = folders.filter((folder) => !inFolder(folder, settings.folders.templates) && !inFolder(folder, settings.folders.files));
  const exact = usable.find((folder) => same(folder, name));
  if (exact) return exact;
  const inside = usable.filter((folder) => same(folder.split('/').at(-1)!, name));
  return inside.length === 1 ? inside[0]! : null;
}

/** A new folder lies inside a known one, or at the top. Its name must come from the person. */
function newFolder(name: unknown, parent: unknown, ground: Ground, heard: string): Spot | null {
  const text = line(name, 60);
  if (!text || !isSaid(text, heard)) return null;
  const known = folderNamed(text, ground);
  if (known !== null) return { folder: known, isNew: false };
  const above = typeof parent === 'string' && parent.trim() ? folderNamed(parent.trim(), ground) : '';
  return { folder: [above ?? '', safeTitle(capital(text))].filter(Boolean).join('/'), isNew: true };
}

/** Without a known place, a note waits in the inbox. */
function spotFor(from: Loose, ground: Ground, heard: string): Spot {
  const inbox = { folder: ground.settings.folders.inbox, isNew: false };
  if (typeof from.place !== 'string' || !from.place.trim()) return inbox;
  const known = folderNamed(from.place.trim(), ground);
  if (known !== null) return { folder: known, isNew: false };
  return newFolder(from.place, from.in, ground, heard) ?? inbox;
}

/** "Yes, put it on Friday" is about what was said before. */
const REFERS = /\b(?:it|that|them|those|this|these|one|ones|both|all|yes|yeah|yep|sure|ok|okay|instead)\b/i;

const KINDS: StepKind[] = ['step', 'rule', 'take'];

/**
 * Checks one thing that Claude proposes. The answer is null when it is not one of the things above, or when its words
 * are not those of the person. Claude also sees names and texts of notes, and somebody else can have written those.
 */
export function readItem(value: unknown, ground: Ground): Item | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const from = value as Loose;
  const { today, said, before } = ground;
  const heard = REFERS.test(said) ? `${said}\n${before}` : said;
  const own = (text: string | null): text is string => text !== null && isSaid(text, heard);
  const timeOf = (value: unknown): number | null => {
    const time = typeof value === 'string' ? readTime(value) : null;
    return time !== null && isTimeSaid(time, heard) ? time : null;
  };

  switch (from.do) {
    case 'task': {
      const text = line(from.text, 200);
      const due = dayOf(from.day, today);
      if (!own(text)) return null;
      const start = timeOf(from.time);
      // A task has no time of day, so with one it goes into the calendar.
      return start === null ? { do: 'task', text: capital(text), due } : { do: 'event', title: capital(text), day: due ?? today, start, length: null, place: null, people: [], meeting: false, repeat: null };
    }
    case 'event': {
      const title = line(from.title);
      const day = dayOf(from.day, today);
      if (!own(title) || day === null) return null;
      const start = timeOf(from.start);
      const place = line(from.place);
      const people = (Array.isArray(from.people) ? from.people : []).map((name) => line(name, 60)).filter((name) => own(name)).slice(0, 12);
      return { do: 'event', title: capital(title), day, start, length: start === null ? null : whole(from.minutes, 1439), place: own(place) ? place : null, people, meeting: from.meeting === true, repeat: typeof from.repeat === 'string' ? readRepeat(from.repeat) : null };
    }
    case 'step': {
      const name = line(from.name, 80);
      if (!own(name)) return null;
      const amount = line(from.amount, 40);
      const start = timeOf(from.start);
      const days: Weekday[] = (typeof from.days === 'string' && readDays(from.days)) || EVERY_DAY;
      const step: StepText = { start, length: start === null ? null : whole(from.minutes, 1439), name: capital(name), amount: own(amount) ? amount : null, days };
      return { do: 'step', step, kind: KINDS.find((kind) => kind === from.kind) ?? 'step' };
    }
    case 'tick': {
      const step = typeof from.step === 'string' ? stepNamed(ground.steps, from.step) : null;
      // It is ticked now, so it must have been said now.
      return step && isSaid(step.name, said) ? { do: 'tick', step } : null;
    }
    case 'note': {
      const text = lines(from.text);
      if (!own(text)) return null;
      const title = line(from.title, 80);
      return { do: 'note', title: own(title) ? nameOf(title) : firstWords(text), text, spot: spotFor(from, ground, heard) };
    }
    case 'add': {
      const text = lines(from.text);
      const note = typeof from.note === 'string' ? ground.noteNamed(from.note) : null;
      if (!own(text)) return null;
      // The words are good, only the note is not there. They wait in the inbox.
      return note ? { do: 'add', note, text } : { do: 'note', title: firstWords(text), text, spot: { folder: ground.settings.folders.inbox, isNew: false } };
    }
    case 'learned': {
      const text = line(from.text, 500);
      return own(text) ? { do: 'learned', text: capital(text) } : null;
    }
    case 'remember': {
      const text = line(from.text, LONGEST_FACT);
      const fact = own(text) ? asFact(text) : null;
      return fact ? { do: 'remember', text: fact } : null;
    }
    case 'folder': {
      const spot = newFolder(from.name, from.in, ground, heard);
      return spot?.isNew ? { do: 'folder', spot } : null;
    }
    case 'defect': {
      const title = line(from.title);
      if (!own(title)) return null;
      const next = line(from.next, 200);
      const area = ground.settings.areas.find((one) => typeof from.area === 'string' && (same(one.name, from.area) || same(one.id, from.area)));
      return { do: 'defect', title: nameOf(title), area: area?.id ?? null, severity: from.severity === 1 || from.severity === 3 ? from.severity : 2, next: own(next) ? next : null };
    }
    case 'spent': {
      const what = line(from.what, 80);
      const amount = typeof from.amount === 'number' ? Math.round(from.amount * 100) / 100 : 0;
      if (!own(what) || !(amount > 0) || amount >= 1e6 || !isNumberSaid(amount, heard)) return null;
      const day = typeof from.day === 'string' && isDay(from.day) && from.day <= today && from.day > addDays(today, -400) ? from.day : today;
      const currency = typeof from.currency === 'string' ? readCurrency(from.currency) : null;
      return { do: 'spent', expense: { day, what: capital(what), amount, currency: currency ?? ground.currency ?? null, category: (typeof from.category === 'string' && readCategory(from.category)) || categoryOf(what) } };
    }
    case 'sets': {
      const name = line(from.exercise, 60);
      const reps = (Array.isArray(from.reps) ? from.reps : []).filter((one) => whole(one, 500)).slice(0, 12) as number[];
      const weight = typeof from.weight === 'number' && from.weight > 0 && from.weight < 1000 ? from.weight : null;
      if (!own(name) || !reps.length || ![...new Set(reps), ...(weight === null ? [] : [weight])].every((number) => isNumberSaid(number, heard))) return null;
      return { do: 'sets', logged: { day: today, name: capital(name.replace(/[|:]/g, ' ')), unit: from.unit === 'lb' ? 'lb' : 'kg', sets: reps.map((count) => ({ weight, reps: count })) } };
    }
    case 'subscription': {
      const name = line(from.name, 80);
      if (!own(name)) return null;
      const price = typeof from.price === 'number' && Number.isFinite(from.price) && from.price >= 0 && from.price < 1e7 ? Math.round(from.price * 100) / 100 : null;
      return { do: 'subscription', name: nameOf(name), price, currency: typeof from.currency === 'string' ? readCurrency(from.currency) : null, every: typeof from.every === 'string' ? readEvery(from.every) : null, next: dayOf(from.next, today) };
    }
    default:
      return null;
  }
}
