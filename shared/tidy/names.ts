import type { NoteMeta, NotePath } from '../types.ts';
import { fold, likeness } from '../fuzzy.ts';
import { titleOf } from '../paths.ts';
import { stem } from './words.ts';

const SMALL = new Set(['a', 'an', 'the', 'of', 'for', 'to', 'and', 'in', 'on', 'at', 'with', 'from', 'by', 'my', 'our', 're', 'about', 's']);
/** Shorter words with one other letter are usually other words, such as Tom and Tim. */
const LONG_WORD = 6;
const ALIKE = 0.8;

const partsOf = (name: string): string[] => {
  const words = fold(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const telling = words.filter((word) => !SMALL.has(word));
  return (telling.length ? telling : words).map(stem);
};
const numbers = (parts: string[]): string => parts.filter((part) => /\d/.test(part)).join(' ');
const keyOf = (parts: string[]): string => [...parts].sort().join(' ');

type Named = Pick<NoteMeta, 'path' | 'title' | 'aliases'>;

export interface Names {
  /** The note this name most likely means, although it is written another way. */
  guess: (name: string) => NotePath | null;
  /** Pairs of notes whose names say the same thing. */
  twins: () => [NotePath, NotePath][];
}

/** Compares names by what they say: "The price lists" is "Price list", and "Onbording" is "Onboarding". */
export function makeNames(notes: Iterable<Named>): Names {
  const byKey = new Map<string, NotePath[]>();
  /** Names that are equal except for one long word, which may hold a typing mistake. */
  const byRest = new Map<string, { word: string; path: NotePath }[]>();
  const byWord = new Map<string, Set<NotePath>>();
  const parts = new Map<NotePath, string[]>();

  const restsOf = (words: string[]): { rest: string; word: string }[] =>
    words.flatMap((word, i) => (word.length < LONG_WORD || /\d/.test(word) ? [] : [{ word, rest: `${keyOf(words.toSpliced(i, 1))}|${word[0]}` }]));
  const alike = (words: string[], than: number): NotePath[] =>
    restsOf(words)
      .flatMap(({ rest, word }) => (byRest.get(rest) ?? []).map((other) => ({ path: other.path, score: likeness(word, other.word) })))
      .filter(({ score }) => score >= than)
      .sort((a, b) => b.score - a.score)
      .map(({ path }) => path);

  for (const { path, title, aliases } of notes) {
    for (const name of [title, ...aliases]) {
      const words = partsOf(name);
      if (!words.length) continue;
      const key = keyOf(words);
      byKey.set(key, [...(byKey.get(key) ?? []), path]);
      for (const { rest, word } of restsOf(words)) byRest.set(rest, [...(byRest.get(rest) ?? []), { word, path }]);
      for (const word of words) byWord.set(word, (byWord.get(word) ?? new Set()).add(path));
    }
    parts.set(path, partsOf(title));
  }

  return {
    guess(name) {
      const words = partsOf(titleOf(name));
      if (!words.length) return null;
      const same = byKey.get(keyOf(words))?.[0] ?? alike(words, 0.72)[0];
      if (same) return same;
      // "Acme" may mean "Acme Foods", when only one note could be meant.
      const near = new Set(words.flatMap((word) => [...(byWord.get(word) ?? [])]));
      const fits = [...near].filter((path) => {
        const other = parts.get(path)!;
        if (numbers(other) !== numbers(words)) return false;
        const [short, long] = other.length < words.length ? [other, words] : [words, other];
        return short.join('').length > 3 && short.every((word) => long.includes(word));
      });
      return fits.length === 1 ? fits[0]! : null;
    },

    twins() {
      const pairs = new Map<string, [NotePath, NotePath]>();
      const add = (a: NotePath, b: NotePath): void => {
        if (a === b) return;
        const pair: [NotePath, NotePath] = a.length < b.length || (a.length === b.length && a < b) ? [a, b] : [b, a];
        pairs.set(pair.join('\n'), pair);
      };
      for (const paths of byKey.values()) for (const path of paths.slice(1)) add(paths[0]!, path);
      for (const [path, words] of parts) {
        for (const other of alike(words, ALIKE)) add(path, other);
        // "Idea 2" next to "Idea" is a copy. With an "Idea 3" it is a series.
        const last = words.at(-1);
        const base = keyOf(words.slice(0, -1));
        if ((last === '2' || last === 'copy') && base && !byKey.has(keyOf([...words.slice(0, -1), '3']))) for (const other of byKey.get(base) ?? []) add(path, other);
      }
      return [...pairs.values()];
    },
  };
}
