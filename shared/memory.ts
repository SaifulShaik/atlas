import { isOfType } from './records.ts';
import { hasCardNumber } from './money.ts';
import { listed, wordsIn } from './talk/words.ts';
import type { NoteMeta, NotePath, Settings } from './types.ts';

/** Something that stays true about a person: "I'm allergic to shellfish". One line in a note with `type: memory`. */
export interface Fact {
  path: NotePath;
  /** 1-based line in the file. */
  line: number;
  /** In their own words. */
  text: string;
}

export const MEMORY = 'Memory';
export const LONGEST_FACT = 200;

/** The latest ones last, as they stand in the note. */
export const readMemory = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): Fact[] =>
  [...notes].filter((note) => isOfType(note, 'memory', settings)).flatMap(({ path, entries = [] }) => entries.flatMap(({ line, text }) => (text.trim() ? [{ path, line, text: text.trim() }] : [])));

/** So much of it goes to Claude. Newer things count more. */
const MOST = { facts: 40, letters: 2400 };
export function memoryForClaude(facts: Fact[]): string[] {
  const found: string[] = [];
  let letters = 0;
  for (const { text } of facts.toReversed()) {
    const short = text.length > LONGEST_FACT ? `${text.slice(0, LONGEST_FACT - 1)}…` : text;
    if (found.length >= MOST.facts || (letters += short.length) > MOST.letters) break;
    found.unshift(short);
  }
  return found;
}

/** A fact as it is written down, or null when it is none. */
export function asFact(words: string): string | null {
  const text = words.replace(/\s+/g, ' ').replace(/^[-*+#>\s]+/, '').replace(/[\s.!,;]+$/, '').trim();
  return text.length < 3 || text.length > LONGEST_FACT || hasCardNumber(text) ? null : text.charAt(0).toUpperCase() + text.slice(1);
}

const TURNED: Record<string, string> = { "i'm": "you're", im: "you're", "i've": "you've", "i'll": "you'll", "i'd": "you'd", i: 'you', me: 'you', my: 'your', mine: 'yours', myself: 'yourself' };
/** "I'm allergic to nuts" becomes "you're allergic to nuts", for Atlas to say. */
export const toYou = (text: string): string =>
  text
    .replace(/[’‘]/g, "'")
    .replace(/\bi am\b/gi, "you're")
    .replace(/\bi was\b/gi, 'you were')
    .replace(/\bam i\b/gi, 'are you')
    .replace(/(?<![\p{L}'])(?:i'm|im|i've|i'll|i'd|i|me|my|mine|myself)(?![\p{L}'])/giu, (word) => TURNED[word.toLowerCase()]!)
    .replace(/^\p{L}/u, (letter) => letter.toLowerCase());

const SMALL = new Set('a an the i im ive my me mine is am are was were be to of in on at for and or that this it its with about do dont not you your'.split(' '));
const telling = (text: string): string[] => [...new Set(wordsIn(text))].filter((word) => !SMALL.has(word));
const close = (a: string, b: string): boolean => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b.replace(/(?:e|s)$/, '')) || b.startsWith(a.replace(/(?:e|s)$/, ''))));

/** The facts somebody means by a few words. All of those words have to be in them. */
export function factsAbout(words: string, facts: Fact[]): Fact[] {
  const wanted = telling(words);
  if (!wanted.length) return [];
  const exact = facts.filter(({ text }) => wordsIn(text).join(' ') === wordsIn(words).join(' '));
  return exact.length ? exact : facts.filter(({ text }) => wanted.every((word) => telling(text).some((other) => close(word, other))));
}

/** A fact that says the same already. */
export const isKnown = (text: string, facts: Fact[]): boolean => facts.some((fact) => wordsIn(fact.text).join(' ') === wordsIn(text).join(' '));

/* ---------- What people say ---------- */

export type MemoryCommand =
  /** Null for a password or a card number. Those do not belong into a note. */
  | { do: 'remember'; text: string | null }
  | { do: 'forget'; facts: Fact[] }
  /** Without words it is about everything. */
  | { do: 'recall'; about: string | null };

const KEEP = /^(?:(?:please )?(?:remember|keep in mind|don't forget|never forget)(?: for (?:next time|later))?(?: that|:|,)|(?:for the record|just so you know|fyi),?(?: that)?) (.+)$/i;
/** "Remember I hate mornings" and "remember my bike is blue". "Remember to" is a task, and "remember the milk" too. */
const KEEP_MINE = /^(?:remember|keep in mind|don't forget|never forget) ((?:i|i'm|im|i've|i am|my|we|our) .+)$/i;
const DROP = /^(?:forget|delete|remove|erase) (?:(?:what (?:you know|i (?:said|told you)) )?about |that |the (?:fact|thing) (?:that|about) |what i said about )(.+?)(?: from (?:your )?memory)?$/i;
const ALL = /^(?:(?:what|tell me (?:what|everything|all)|show me (?:what|everything)) (?:do |that )?you (?:know|remember|have learned|learned|'ve learned)(?: about me)?|who am i|what have i told you(?: about me)?|(?:open|show(?: me)?) (?:your|my) memory)$/i;
const ONE = /^(?:what do you (?:know|remember) about|do you (?:know|remember)(?: anything)? about|what did i (?:say|tell you) about) (.+)$/i;
const SECRET = /\b(?:pass ?(?:word|code|phrase)|pin(?: code| number| is)|cvv|social (?:security|insurance)(?: number)?)\b/i;
/** Only a moment is meant with these, and that is no fact. */
const SOON = /\b(?:tomorrow|(?:on|next|this) (?:mon|tues|wednes|thurs|fri|satur|sun)day|next (?:week|month)|at \d{1,2}(?::\d\d)? ?(?:am|pm)?|tonight|today|this (?:morning|afternoon|evening)|in (?:an?|\d+) (?:minutes?|hours?))\b/i;

/** What is not in the memory may still stand in a note, and Claude knows those. */
export function readMemoryCommand(text: string, facts: Fact[]): MemoryCommand | null {
  if (ALL.test(text)) return { do: 'recall', about: null };
  const asked = ONE.exec(text)?.[1];
  if (asked) return /^(?:me|myself)$/i.test(asked) ? { do: 'recall', about: null } : factsAbout(asked, facts).length ? { do: 'recall', about: asked } : null;
  const drop = DROP.exec(text)?.[1];
  // "Forget that" alone means the last thing that was said.
  const found = drop ? factsAbout(drop, facts) : [];
  if (found.length) return { do: 'forget', facts: found };
  const keep = KEEP.exec(text)?.[1] ?? KEEP_MINE.exec(text)?.[1];
  if (keep && (SECRET.test(keep) || hasCardNumber(keep))) return { do: 'remember', text: null };
  const fact = keep && !SOON.test(keep) && !/^(?:to|i (?:have|need|want|got) to|i(?:'ve| have) got to|i must|i should)\b/i.test(keep) ? asFact(keep) : null;
  return fact ? { do: 'remember', text: fact } : null;
}

/** For the ear. */
export function sayMemory(facts: Fact[], about: string | null): string {
  const found = about ? factsAbout(about, facts) : facts;
  if (!found.length) return about ? `You haven't told me to remember anything about ${toYou(about)}.` : "You haven't told me anything to remember yet. Say \"remember that\", and then what it is.";
  const last = found.slice(-5).map(({ text }) => toYou(text));
  const more = found.length - last.length;
  return `${more ? `I remember ${found.length} things. The latest are` : 'I remember'} that ${listed(last)}.`;
}
