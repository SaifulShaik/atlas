import type { AreaId, NoteMeta, NotePath, Settings } from '../types.ts';
import { isDay } from '../dates.ts';
import { fold } from '../fuzzy.ts';
import type { Graph } from '../links.ts';
import { findLinks, maskCode, splitFrontMatter } from '../parse.ts';
import { inFolder } from '../paths.ts';
import { USUAL_WORDS, wordsOf } from './words.ts';

export interface PlaceIdea {
  /** "Sales", or a folder inside it. */
  folder: string;
  area: AreaId;
  /** 0 to 1. */
  score: number;
  /** Why, in a few words: "Links to Acme Foods". */
  reason: string;
}

export interface Similar {
  path: NotePath;
  /** 0 to 1. */
  score: number;
}

/** A thought or note that still needs a place. */
export interface Loose {
  title: string;
  /** Its full text. */
  text: string;
  tags?: string[];
  /** Where it is now, when it is a note already. */
  path?: NotePath;
}

export interface TidyIndex {
  /** Where the note most likely belongs, best first. Empty when that is not clear. */
  places: (note: Loose) => PlaceIdea[];
  /** Notes about the same thing, closest first. */
  similar: (note: Loose, limit?: number) => Similar[];
  /** Notes named in a text without a link. */
  mentioned: (text: string, except?: NotePath) => NotePath[];
}

interface Doc {
  note: NoteMeta;
  /** How much each word says about the note. */
  words: Map<string, number>;
}

const WEIGHT = { title: 3, tag: 3, heading: 1.5, text: 1 };

/** Reading a note into words is the slow part, and most notes stay the same from one change to the next. */
const docs = new WeakMap<NoteMeta, Doc>();
function docOf(note: NoteMeta): Doc {
  let doc = docs.get(note);
  if (doc) return doc;
  doc = { note, words: weigh(note.title, note.excerpt, note.tags, note.headings.map(({ text }) => text).join(' ')) };
  docs.set(note, doc);
  return doc;
}

function weigh(title: string, text: string, tags: string[], headings = ''): Map<string, number> {
  const words = new Map<string, number>();
  const add = (keys: Iterable<string>, weight: number): void => {
    for (const key of keys) words.set(key, Math.max(words.get(key) ?? 0, weight));
  };
  add(wordsOf(text).keys(), WEIGHT.text);
  add(wordsOf(headings).keys(), WEIGHT.heading);
  add(wordsOf(title).keys(), WEIGHT.title);
  add(tags.map((tag) => `#${fold(tag)}`), WEIGHT.tag);
  return words;
}

const nameKey = (text: string): string => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
const LONGEST_NAME = 5;

/*
 * These numbers were tuned on the starter notes, the sample company and a list of short jottings,
 * with a wrong suggestion counting more than none.
 */
/** A few imaginary notes in every area, so one real note does not decide everything. */
const HEAD_START = 4;
/** How many notes one word from the usual list is worth. */
const USUAL = 6;
/** A word seen in fewer notes than this says little yet. */
const FAMILIAR = 3;
/** Below this, and without this lead over the second area, say nothing. */
const ENOUGH = 1.8;
const LEAD = 1.3;

/** Learns from sorted notes what each area is about. Build it once and ask it as often as you like. */
export function makeTidyIndex(notes: Iterable<NoteMeta>, graph: Graph, { areas, folders }: Settings): TidyIndex {
  const slot = new Map(areas.map((area, i) => [area.id, i]));
  const sizes = areas.map(() => 0);
  /** For each word: how many notes of each area hold it. */
  const counts = new Map<string, number[]>();
  /** For each word: the notes that hold it. */
  const holders = new Map<string, Doc[]>();
  const names = new Map<string, NotePath>();
  const byPath = new Map<NotePath, NoteMeta>();
  let total = 0;

  const countsOf = (word: string): number[] => {
    let list = counts.get(word);
    if (!list) counts.set(word, (list = areas.map(() => 0)));
    return list;
  };
  areas.forEach((area, i) => {
    const learn = (text: string, weight: number): void => {
      for (const word of wordsOf(text).keys()) countsOf(word)[i] = Math.max(countsOf(word)[i]!, weight);
    };
    learn(area.purpose, 1.5);
    learn(USUAL_WORDS[area.id] ?? '', USUAL);
    learn(area.name, 3);
  });

  for (const note of notes) {
    byPath.set(note.path, note);
    if (inFolder(note.path, folders.templates) || inFolder(note.path, folders.inbox)) continue;
    const doc = docOf(note);
    total++;
    const at = note.area === null ? undefined : slot.get(note.area);
    if (at !== undefined) sizes[at]!++;
    for (const word of doc.words.keys()) {
      if (at !== undefined) countsOf(word)[at]!++;
      const list = holders.get(word);
      if (list) list.push(doc);
      else holders.set(word, [doc]);
    }
    if (isDay(note.title)) continue;
    for (const name of [note.title, ...note.aliases]) {
      const key = nameKey(name);
      if (key.length > 3 && !names.has(key)) names.set(key, note.path);
    }
  }

  const rarity = (word: string): number => Math.log((total + 1) / ((holders.get(word)?.length ?? 0) + 0.5));

  /** Among few areas a word cannot stand out as much. This makes up for it. The usual eight give 1. */
  const scale = areas.length > 1 ? Math.log(8) / Math.log(areas.length) : 0;

  /** How typical a word is for each area. Above zero means more than elsewhere. */
  function typical(word: string): number[] | null {
    const list = counts.get(word);
    if (!list) return null;
    const shares = list.map((count, i) => (count + 0.02) / (sizes[i]! + HEAD_START));
    const mean = shares.reduce((sum, share) => sum + share, 0) / shares.length;
    const seen = list.reduce((sum, count) => sum + count, 0);
    return shares.map((share) => Math.log(share / mean) * scale * (seen / (seen + FAMILIAR)));
  }

  function mentioned(text: string, except?: NotePath): NotePath[] {
    const written = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map(([word]) => word);
    const words = written.map(fold);
    const found = new Set<NotePath>();
    for (let i = 0; i < words.length; i++) {
      for (let n = LONGEST_NAME; n > 0; n--) {
        if (i + n > words.length) continue;
        // One plain word such as "team" is not a name. "Harbor" inside a sentence is.
        if (n === 1 && (i === 0 || written[i] === words[i])) continue;
        const path = names.get(words.slice(i, i + n).join(' '));
        if (!path || path === except) continue;
        found.add(path);
        break;
      }
    }
    return [...found];
  }

  function similar({ title, text, tags = [], path }: Loose, limit = 8): Similar[] {
    const words = weigh(title, splitFrontMatter(text).body, tags);
    const scores = new Map<Doc, number>();
    let size = 0;
    for (const [word, weight] of words) {
      const rare = rarity(word);
      size += (weight * rare) ** 2;
      for (const doc of holders.get(word) ?? []) scores.set(doc, (scores.get(doc) ?? 0) + weight * doc.words.get(word)! * rare ** 2);
    }
    return [...scores]
      .filter(([doc]) => doc.note.path !== path)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit * 3)
      .map(([doc, score]) => {
        const own = Math.sqrt([...doc.words].reduce((sum, [word, weight]) => sum + (weight * rarity(word)) ** 2, 0));
        return { path: doc.note.path, score: score / (own * Math.sqrt(size) || 1) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  function places(note: Loose): PlaceIdea[] {
    const { title, tags = [], path } = note;
    const { body } = splitFrontMatter(note.text);
    const linked = new Set<NotePath>();
    for (const link of findLinks(maskCode(body))) {
      const target = graph.resolve(link.target, path);
      if (target && target !== path) linked.add(target);
    }
    const linking = new Set(path ? (graph.back.get(path) ?? []).map(({ from }) => from) : []);
    const named = mentioned(`${title}\n${body}`, path).filter((other) => !linked.has(other));

    const written = wordsOf(`${title}\n${body}`);
    const facts = areas.map(() => ({ links: 0, words: [] as { word: string; score: number }[], about: [] as NotePath[], reasons: [] as string[] }));
    const titled = (paths: NotePath[]): string => byPath.get(paths[0]!)?.title ?? '';
    const learnFrom = (paths: Iterable<NotePath>, weight: number, say: (paths: NotePath[], place: string) => string): void => {
      const sorted = [...paths].filter((other) => byPath.get(other)?.area);
      areas.forEach((area, i) => {
        const here = sorted.filter((other) => byPath.get(other)!.area === area.id);
        if (!here.length) return;
        const fact = facts[i]!;
        // Links to many areas say less about each of them.
        fact.links += weight * (0.55 + 0.45 * here.length) * (here.length / sorted.length) ** 1.5;
        fact.about.push(...here);
        fact.reasons.push(say(here, area.name));
      });
    };
    learnFrom(linked, 1, (paths, place) => (paths.length === 1 ? `Links to ${titled(paths)}` : `Links to ${paths.length} notes in ${place}`));
    learnFrom(linking, 1.6, (paths) => `${titled(paths)} links to it`);
    learnFrom(named, 0.8, (paths) => `Mentions ${titled(paths)}`);

    const say = new Map(tags.map((tag) => [`#${fold(tag)}`, `#${tag}`]));
    for (const [word, weight] of weigh(title, body, tags)) {
      typical(word)?.forEach((score, i) => {
        if (score > 0.4) facts[i]!.words.push({ word, score: score * (weight > 1 ? 1.35 : 1) });
      });
      if (!say.has(word)) say.set(word, written.get(word) ?? word);
    }

    const ideas = facts.map((fact, i) => {
      const best = fact.words.sort((a, b) => b.score - a.score).slice(0, 6);
      const byWords = best.reduce((sum, { score }, rank) => sum + score / (1 + rank * 0.35), 0);
      const area = areas[i]!;
      return { area, fact, raw: fact.links + byWords, words: best.map(({ word }) => word) };
    });
    ideas.sort((a, b) => b.raw - a.raw);
    const [first, second] = ideas;
    if (!first || first.raw < ENOUGH || (second && first.raw < second.raw * LEAD)) return [];
    return ideas
      .filter(({ raw }) => raw >= ENOUGH && raw >= first.raw * 0.5)
      .slice(0, 3)
      .map(({ area, fact, raw, words }) => {
        const near = sharing(area.id, words);
        // A link or a name says more to people than words in common.
        const reason = fact.links > 0.7 ? fact.reasons[0]! : near.length > 2 ? `Similar to ${near.length} notes in ${area.name}` : wordReason(words, say);
        return { area: area.id, folder: folderIn(area.folder, [...fact.about, ...near]), score: 1 - Math.exp(-raw / 3), reason };
      });
  }

  /** Notes of an area that have at least two of these words. */
  function sharing(area: AreaId, words: string[]): NotePath[] {
    const shared = new Map<NotePath, number>();
    for (const word of words) for (const { note } of holders.get(word) ?? []) if (note.area === area) shared.set(note.path, (shared.get(note.path) ?? 0) + 1);
    return [...shared].filter(([, count]) => count > 1).map(([path]) => path);
  }

  function wordReason(words: string[], say: Map<string, string>): string {
    const spoken = words.slice(0, 2).map((word) => say.get(word)!);
    return spoken[0]?.startsWith('#') ? `Tagged ${spoken[0]}` : `Mentions ${spoken.map((word) => (/^\p{Lu}\p{Ll}/u.test(word) ? word.toLowerCase() : word)).join(' and ')}`;
  }

  /** A folder inside the area, when most of the related notes are in it. */
  function folderIn(area: string, related: NotePath[]): string {
    const inside = [...new Set(related)].map((path) => byPath.get(path)?.folder ?? '').filter((folder) => inFolder(folder, area));
    const votes = Map.groupBy(inside, (folder) => folder);
    const [folder, own] = [...votes].sort((a, b) => b[1].length - a[1].length)[0] ?? [area, []];
    return own.length > 1 && own.length > inside.length / 2 ? folder : area;
  }

  return { places, similar, mentioned };
}
