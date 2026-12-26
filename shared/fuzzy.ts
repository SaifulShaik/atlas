/**
 * Finds things by a few letters of their name, the way people type them:
 * "gq" finds "Goals for this quarter" and "prcng" finds "Pricing".
 */

/** Part of a text as [start, end). */
export type Range = [start: number, end: number];

const LETTERS: Record<string, string> = { ø: 'o', đ: 'd', ł: 'l', ı: 'i', ß: 's', ς: 'σ' };
const plainChars = new Map<string, string>();

function plainChar(char: string): string {
  let plain = plainChars.get(char);
  if (plain === undefined) {
    const parts = char.normalize('NFD');
    // Only accents are dropped. Korean letters also split into parts, and those must stay together.
    const base = (/^.[\u0300-\u036f]+$/.test(parts) ? parts.charAt(0) : char).toLowerCase();
    plain = LETTERS[base] ?? (base.length === 1 ? base : char);
    plainChars.set(char, plain);
  }
  return plain;
}

/** Lower case without accents. The length stays the same, so positions still fit the original. */
export const fold = (text: string): string => text.replace(/[^\0-\x7f]/g, plainChar).toLowerCase();

/** Longer names are only compared up to here. */
const MAX_TEXT = 160;
const MAX_WORD = 32;

const LETTER = 16;
/** For a letter that starts a word. */
const START = 8;
/** For a letter right after the one before. */
const NEXT = 8;
const GAP = 3;

interface Prepared {
  text: string;
  folded: string;
  /** 1 where a word starts: after a space or a sign, at a capital and at a number. */
  starts: Uint8Array;
}

const isUpper = (char: string): boolean => char !== char.toLowerCase();
const isDigit = (char: string): boolean => char >= '0' && char <= '9';
const isSign = (char: string): boolean => (char < '\x80' ? !/[a-z\d]/i.test(char) : !/[\p{L}\p{N}]/u.test(char));

function prepare(text: string): Prepared {
  const cut = text.slice(0, MAX_TEXT);
  const starts = new Uint8Array(cut.length);
  let before = ' ';
  for (let i = 0; i < cut.length; i++) {
    const char = cut[i]!;
    if (!isSign(char) && (isSign(before) || (isUpper(char) && !isUpper(before)) || (isDigit(char) && !isDigit(before)))) starts[i] = 1;
    before = char;
  }
  return { text, folded: fold(cut), starts };
}

interface WordMatch {
  score: number;
  /** Positions of the matched letters. */
  at: number[];
}

const scores = new Float64Array(MAX_WORD * MAX_TEXT);
const origins = new Int16Array(MAX_WORD * MAX_TEXT);

/**
 * Finds the best place for the letters of `word`, in order. After the first letter, each one must
 * follow directly, come later in the same word, or start another word. Jumping into the middle
 * of another word does not count: that finds everything and helps nobody.
 */
function matchLetters(word: string, { folded, starts }: Prepared): WordMatch | null {
  const width = folded.length;
  for (let row = 0; row < word.length; row++) {
    /** Best earlier letter in this word, and in any word, that is not right before this one. */
    let near = -Infinity;
    let nearAt = -1;
    let far = -Infinity;
    let farAt = -1;
    let wordStart = 0;
    let found = false;
    for (let i = 0; i < width; i++) {
      if (starts[i]) {
        wordStart = i;
        near = -Infinity;
      }
      if (row > 0 && i > 1) {
        const earlier = scores[(row - 1) * MAX_TEXT + i - 2]!;
        near -= 1;
        if (i - 2 >= wordStart && earlier - GAP > near) [near, nearAt] = [earlier - GAP, i - 2];
        far -= 0.25;
        if (earlier - GAP > far) [far, farAt] = [earlier - GAP, i - 2];
      }
      const cell = row * MAX_TEXT + i;
      let best = -Infinity;
      let origin = -1;
      if (folded[i] === word[row]) {
        if (row === 0) {
          if (starts[i]) best = 2 * START - Math.min(i, 12) / 2;
        } else {
          const direct = i > 0 ? scores[cell - MAX_TEXT - 1]! + NEXT : -Infinity;
          if (direct > best) [best, origin] = [direct, i - 1];
          if (near > best) [best, origin] = [near, nearAt];
          if (starts[i] && far + START > best) [best, origin] = [far + START, farAt];
        }
      }
      scores[cell] = best + LETTER;
      origins[cell] = origin;
      found ||= best > -Infinity;
    }
    if (!found) return null;
  }
  const lastRow = (word.length - 1) * MAX_TEXT;
  let end = 0;
  for (let i = 1; i < width; i++) if (scores[lastRow + i]! > scores[lastRow + end]!) end = i;
  const at: number[] = [];
  for (let row = word.length - 1, i = end; row >= 0; i = origins[row * MAX_TEXT + i]!, row--) at.unshift(i);
  return { score: scores[lastRow + end]!, at };
}

function matchWord(word: string, text: Prepared): WordMatch | null {
  const letters = matchLetters(word, text);
  const inside = text.folded.indexOf(word);
  if (inside < 0) return letters;
  // "board" is also in "Onboarding", but a word that starts with it is a better answer.
  const score = word.length * LETTER + (word.length - 1) * NEXT - START - Math.min(inside, 12) / 2;
  if (letters && letters.score >= score) return letters;
  return { score, at: Array.from({ length: word.length }, (_, i) => inside + i) };
}

/** Joins single positions into [start, end) pairs. */
function toRanges(positions: number[]): Range[] {
  const ranges: Range[] = [];
  for (const at of [...new Set(positions)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last?.[1] === at) last[1] = at + 1;
    else ranges.push([at, at + 1]);
  }
  return ranges;
}

export interface Findable {
  /** The name on screen. Matches in it are marked. */
  name: string;
  /** Other names, such as aliases. They count a little less. */
  also?: string[];
  /** Where it lives, such as a folder. It counts least, and tells two equal names apart. */
  place?: string;
  /** When it was last opened or edited, in milliseconds since 1970. */
  time?: number;
}

export interface Found<T> {
  item: T;
  score: number;
  ranges: Range[];
  /** The other name that matched, when the name itself did not. */
  also: string | null;
}

const wordsOf = (query: string): string[] =>
  fold(query.normalize('NFC'))
    .split(/[\s/]+/)
    .filter(Boolean)
    .map((word) => word.slice(0, MAX_WORD))
    .slice(0, 8);

const DAY = 86_400_000;

/**
 * Prepares a list once, so every key press after that is quick. The result ranks the list for a query:
 * every word must be in the name, another name or the place. Word starts, letters in a row,
 * short names and recent ones come first.
 */
export function makeFinder<T>(items: Iterable<T>, describe: (item: T) => Findable): (query: string, limit?: number, now?: number) => Found<T>[] {
  const entries = Array.from(items, (item) => {
    const { name, also = [], place, time } = describe(item);
    return { item, name: prepare(name), also: also.map(prepare), place: place ? prepare(place) : null, time: time ?? 0 };
  });
  return (query, limit = 50, now = Date.now()) => {
    const words = wordsOf(query);
    if (!words.length) return [];
    const whole = fold(query.normalize('NFC')).trim();
    const found: (Found<T> & { time: number })[] = [];
    for (const { item, name, also, place, time } of entries) {
      let score = 0;
      let letters = 0;
      let other: string | null = null;
      const positions: number[] = [];
      const fits = words.every((word) => {
        const inName = matchWord(word, name);
        let best = inName?.score ?? 0;
        let from: Prepared | null = null;
        for (const text of also) {
          const match = matchWord(word, text);
          if (match && match.score * 0.85 > best) [best, from] = [match.score * 0.85, text];
        }
        const inPlace = place && matchWord(word, place);
        if (inPlace && inPlace.score * 0.5 > best) best = inPlace.score * 0.5;
        else if (from) other = from.text;
        else if (inName) {
          positions.push(...inName.at);
          letters += word.length;
        }
        score += best;
        return best > 0;
      });
      if (!fits) continue;
      if (name.folded === whole) score += 50;
      else if (name.folded.startsWith(whole)) score += 15;
      score -= Math.min(name.folded.length - letters, 60) * 0.2;
      if (time) score += 10 * 0.5 ** (Math.max(0, now - time) / (7 * DAY));
      found.push({ item, score, ranges: toRanges(positions), also: other, time });
    }
    return found
      .sort((a, b) => b.score - a.score || b.time - a.time)
      .slice(0, limit)
      .map(({ time: _time, ...result }) => result);
  };
}

/** One mistake in a word of four letters is fine, two in a word of seven are not. */
const ALIKE = 0.72;

/** How much two words look alike, from 0 to 1. A missing, extra, wrong or swapped letter counts as one mistake. */
export function likeness(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < longest * ALIKE) return 0;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1]));
      if (a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
      next.push(cost);
    }
    [before, row] = [row, next];
  }
  return 1 - row[b.length]! / longest;
}

/** Names that look like the query although some letters are wrong: "startegy" finds "Strategy". */
export function closest<T>(query: string, items: Iterable<T>, nameOf: (item: T) => string, limit = 5): T[] {
  const words = wordsOf(query).filter((word) => word.length > 2);
  if (!words.length) return [];
  return Array.from(items, (item) => {
    const parts = fold(nameOf(item)).split(/[^\p{L}\p{N}]+/u);
    const score = words.reduce((sum, word) => sum + Math.max(...parts.map((part) => likeness(word, part))), 0) / words.length;
    return { item, score };
  })
    .filter(({ score }) => score >= ALIKE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
}
