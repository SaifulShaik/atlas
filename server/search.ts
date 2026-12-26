import { fold } from '../shared/fuzzy.ts';
import { plainText, splitFrontMatter } from '../shared/parse.ts';
import { inFolder } from '../shared/paths.ts';
import { parseQuery, type Filter, type Term } from '../shared/query.ts';
import type { NoteMeta, SearchHit, SearchResult, SearchSnippet, Settings } from '../shared/types.ts';

export interface SearchInput {
  notes: Iterable<{ meta: NoteMeta; content: string }>;
  settings: Settings;
  /** Number of notes connected to this one. */
  degree: (path: string) => number;
  /** Notes to answer with. `total` still counts all of them. */
  limit?: number;
  now?: number;
}

/** Everything of a note that can match, ready to compare. Made once for each version of a note. */
interface Doc {
  title: string;
  names: string[];
  headings: string[];
  tags: string[];
  folder: string;
  content: string;
  text: string;
}

type Note = { meta: NoteMeta; doc: Doc };

const SNIPPETS = 3;
const SNIPPET_LENGTH = 180;
const DAY = 86_400_000;

const docs = new WeakMap<NoteMeta, Doc>();
const clean = (text: string): string => fold(text.normalize('NFC'));

function docOf(meta: NoteMeta, source: string): Doc {
  let doc = docs.get(meta);
  if (!doc) {
    const content = source.normalize('NFC');
    doc = {
      title: clean(meta.title),
      names: meta.aliases.map(clean),
      headings: meta.headings.map((heading) => clean(heading.text)),
      tags: meta.tags.map(clean),
      folder: clean(meta.folder),
      content,
      text: fold(content),
    };
    docs.set(meta, doc);
  }
  return doc;
}

const isLetter = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Position of the best match: one that starts a word when there is one. -1 when there is none. */
function whereIn(text: string, term: string): number {
  const first = text.indexOf(term);
  for (let at = first, tries = 0; at >= 0 && tries < 20; at = text.indexOf(term, at + 1), tries++) if (!isLetter(text[at - 1])) return at;
  return first;
}

/** Points for one field. A match at the start of a word counts more than one inside it. */
const points = (text: string, term: string, most: number): number => {
  const at = whereIn(text, term);
  return at < 0 ? 0 : isLetter(text[at - 1]) ? most * 0.5 : most;
};
/** The same for names, where a perfect match counts even more. */
const best = (names: string[], term: string, most: number): number => names.reduce((top, name) => Math.max(top, name === term ? most * 1.25 : points(name, term, most)), 0);

/** "the **best** plan" also counts as "the best plan". Only looked at when all its words are there. */
const hasMarkedPhrase = ({ text, content }: Doc, term: Term): boolean =>
  term.phrase && term.text.split(' ').every((word) => text.includes(word)) && content.split('\n').some((line) => /[*_[`~=]/.test(line) && fold(plainText(line)).includes(term.text));

/** How well one word fits a note, or 0 when it is not there. */
function scoreTerm(doc: Doc, term: Term): number {
  const { text } = term;
  const fields = [best([doc.title], text, 40), best(doc.names, text, 30), best(doc.headings, text, 14), best(doc.tags, text, 10), points(doc.text, text, 4)];
  const top = Math.max(...fields);
  if (!top) return hasMarkedPhrase(doc, term) ? 4 : 0;
  // The best place decides. More places only help a little.
  return top + fields.filter((value) => value > 0).length;
}

/** Values that a filter means: the exact ones, or while someone still types, the ones that start like it. */
function meant(values: Iterable<string>, wanted: string, fits: (value: string) => boolean): Set<string> {
  const all = [...values];
  const exact = all.filter(fits);
  return new Set(exact.length ? exact : all.filter((value) => value.startsWith(wanted)));
}

function filterTest({ key, value }: Filter, notes: Note[], { settings, degree }: SearchInput): (note: Note) => boolean {
  const wanted = clean(value).replace(/^\/+|\/+$/g, '');
  switch (key) {
    case 'tag': {
      const tags = meant(new Set(notes.flatMap(({ doc }) => doc.tags)), wanted, (tag) => tag === wanted || tag.startsWith(`${wanted}/`));
      return ({ doc }) => doc.tags.some((tag) => tags.has(tag));
    }
    case 'area': {
      const names = new Map(settings.areas.map((area) => [clean(area.name), area.id]));
      const areas = new Set(Array.from(meant(names.keys(), wanted, (name) => name === wanted || names.get(name) === wanted), (name) => names.get(name)));
      return ({ meta }) => meta.area !== null && areas.has(meta.area);
    }
    case 'in': {
      // "in:Deals" also finds Sales/Deals.
      const folders = meant(new Set(notes.map(({ doc }) => doc.folder)), wanted, (folder) => `/${folder}/`.includes(`/${wanted}/`));
      return ({ doc }) => folders.has(doc.folder);
    }
    case 'is': {
      const isTemplate = ({ meta }: Note): boolean => inFolder(meta.path, settings.folders.templates);
      if (value === 'task') return (note) => note.meta.tasks.some((task) => !task.done) && !isTemplate(note);
      return (note) => degree(note.meta.path) === 0 && !isTemplate(note);
    }
    case 'has':
      return ({ meta }) => meta.links.length > 0;
  }
}

/** Where the terms are in a text, as [start, end) pairs in order that do not overlap. */
function rangesIn(text: string, terms: string[]): [number, number][] {
  const folded = fold(text);
  const found: [number, number][] = [];
  for (const term of terms) {
    for (let at = folded.indexOf(term); at >= 0 && found.length < 50; at = folded.indexOf(term, at + term.length)) found.push([at, at + term.length]);
  }
  const ranges: [number, number][] = [];
  for (const [start, end] of found.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    const last = ranges.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }
  return ranges;
}

/** One line as people read it, with its matches. Long lines are cut around the first match. */
function snippetOf(line: number, source: string, terms: string[]): SearchSnippet {
  const plain = plainText(source).replace(/^#{1,6}\s+/, '');
  // What matched may be hidden in a link or a property. Then the line is shown as it is written.
  const readable = !terms.length || rangesIn(plain, terms).length > 0;
  let text = (readable && plain) || source.trim();
  if (text.length > SNIPPET_LENGTH) {
    const first = rangesIn(text, terms)[0]?.[0] ?? 0;
    let from = Math.max(0, Math.min(first - 50, text.length - SNIPPET_LENGTH));
    if (from > 0) from = text.indexOf(' ', from) + 1 || from;
    text = `${from > 0 ? '…' : ''}${text.slice(from, from + SNIPPET_LENGTH).trimEnd()}${from + SNIPPET_LENGTH < text.length ? '…' : ''}`;
  }
  return { line, text, ranges: rangesIn(text, terms) };
}

/** The lines that show best why a note was found, in the order of the note. */
function snippetsOf({ meta, doc }: Note, terms: string[], wantsTasks: boolean): SearchSnippet[] {
  if (!terms.length && !wantsTasks) return [];
  const lines = doc.content.split(/\r?\n/);
  const folded = doc.text.split(/\r?\n/);
  const skip = splitFrontMatter(doc.content).lines;
  const tasks = new Set(meta.tasks.filter((task) => !task.done).map((task) => task.line - 1));
  const found: { index: number; score: number }[] = [];
  folded.forEach((line, index) => {
    if (!line.trim()) return;
    let score = 0;
    for (const term of terms) if (line.includes(term)) score += 2;
    if (!score && terms.some((term) => term.includes(' ')) && rangesIn(plainText(lines[index]!), terms).length) score = 2;
    if (wantsTasks && tasks.has(index)) score += 3;
    if (!score) return;
    if (/^#{1,6}\s/.test(line)) score += 1;
    found.push({ index, score });
  });
  // Properties such as "tags: [customer]" say little, so they only show when nothing else matches.
  const text = found.filter(({ index }) => index >= skip);
  return (text.length ? text : found)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, SNIPPETS)
    .sort((a, b) => a.index - b.index)
    .map(({ index }) => snippetOf(index + 1, lines[index]!, terms));
}

/** Finds notes in memory. Words are compared as plain text, never as patterns. */
export function search(source: string, input: SearchInput): SearchResult {
  const { settings, degree, limit = 100, now = Date.now() } = input;
  const { terms, filters } = parseQuery(source);
  const result: SearchResult = { query: source, total: 0, hits: [] };
  if (!terms.length && !filters.length) return result;

  const notes = Array.from(input.notes, ({ meta, content }): Note => ({ meta, doc: docOf(meta, content) }));
  const tests = filters.map((filter) => ({ fits: filterTest(filter, notes, input), not: filter.not }));
  const wanted = terms.filter((term) => !term.not);
  const unwanted = terms.filter((term) => term.not);
  const whole = wanted.map((term) => term.text).join(' ');

  const found: { note: Note; score: number }[] = [];
  for (const note of notes) {
    const { meta, doc } = note;
    if (!tests.every(({ fits, not }) => fits(note) !== not)) continue;
    let score = 0;
    const fits = wanted.every((term) => {
      const value = scoreTerm(doc, term);
      score += value;
      return value > 0;
    });
    if (!fits || unwanted.some((term) => scoreTerm(doc, term) > 0)) continue;
    if (wanted.length > 1) score += points(doc.title, whole, 40) + points(doc.text, whole, 6);
    score += 6 * 0.5 ** (Math.max(0, now - meta.modified) / (30 * DAY)) + Math.min(Math.log2(1 + degree(meta.path)), 4);
    if (inFolder(meta.path, settings.folders.templates)) score *= 0.5;
    found.push({ note, score });
  }
  // Without words there is nothing to rank by, so the newest edit comes first.
  found.sort((a, b) => (wanted.length ? b.score - a.score : 0) || b.note.meta.modified - a.note.meta.modified || a.note.meta.path.localeCompare(b.note.meta.path));

  const texts = wanted.map((term) => term.text);
  const wantsTasks = filters.some(({ key, value, not }) => key === 'is' && value === 'task' && !not);
  result.total = found.length;
  result.hits = found.slice(0, limit).map(({ note, score }): SearchHit => {
    const title = note.meta.title.normalize('NFC');
    return { path: note.meta.path, title, area: note.meta.area, score: Math.round(score * 10) / 10, titleRanges: rangesIn(title, texts), snippets: snippetsOf(note, texts, wantsTasks) };
  });
  return result;
}
