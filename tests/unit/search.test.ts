import { describe, expect, it } from 'vitest';
import { search } from '../../server/search.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { buildGraph } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { hasFilter, parseQuery, toggleFilter, withoutFilters } from '../../shared/query.ts';
import type { SearchHit, Settings } from '../../shared/types.ts';

const NOW = Date.UTC(2026, 11, 25);
const settings = {
  areas: DEFAULT_AREAS,
  folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' },
} as Settings;

/** Notes are given as path and text. Later ones are older. */
function vault(files: Record<string, string>) {
  const notes = Object.entries(files).map(([path, content], i) => {
    const time = NOW - i * 86_400_000;
    return { meta: parseNote({ path, content, created: time, modified: time, rev: String(i), areas: DEFAULT_AREAS }), content };
  });
  const { degree } = buildGraph(notes.map((note) => note.meta));
  return (query: string, limit?: number) => search(query, { notes, settings, degree, limit, now: NOW });
}
const names = (hits: SearchHit[]): string[] => hits.map((hit) => hit.title);
const marked = ({ text, ranges }: { text: string; ranges: [number, number][] }): string[] => ranges.map(([start, end]) => text.slice(start, end));

describe('the words of a search', () => {
  it('reads words, phrases, exclusions and filters', () => {
    expect(parseQuery('Café "second  plan" -old tag:customer -in:"Sales/Old deals" #vip is:TASK')).toEqual({
      terms: [
        { text: 'cafe', phrase: false, not: false },
        { text: 'second plan', phrase: true, not: false },
        { text: 'old', phrase: false, not: true },
      ],
      filters: [
        { key: 'tag', value: 'customer', not: false },
        { key: 'in', value: 'Sales/Old deals', not: true },
        { key: 'tag', value: 'vip', not: false },
        { key: 'is', value: 'task', not: false },
      ],
      unknown: [],
    });
  });

  it('leaves out what is not finished and names what it does not know', () => {
    expect(parseQuery('tag: is:ta - "" is:blue')).toEqual({ terms: [], filters: [], unknown: ['is:blue'] });
    expect(parseQuery('https://a.example 12:30 note-taking').terms.map((term) => term.text)).toEqual(['https://a.example', '12:30', 'note-taking']);
  });

  it('writes filters into the search and takes them out', () => {
    expect(toggleFilter('pricing', 'tag', 'customer')).toBe('pricing tag:customer');
    expect(toggleFilter('pricing tag:', 'in', 'Old deals')).toBe('pricing in:"Old deals"');
    expect(toggleFilter('area:Sales pricing', 'area', 'Product')).toBe('pricing area:Product');
    expect(toggleFilter('a tag:Customer  b', 'tag', 'customer')).toBe('a b');
    expect(hasFilter('-tag:x #y', 'tag', 'x')).toBe(false);
    expect(hasFilter('-tag:x #y', 'tag', 'y')).toBe(true);
    expect(withoutFilters('old "two words" is:task #x -draft')).toBe('old "two words" -draft');
  });
});

describe('search', () => {
  it('needs every word, in any order, without case or accents', () => {
    const find = vault({ 'Sales/A.md': 'Lunch at the Café\nwith Ana', 'Sales/B.md': 'cafe only' });
    expect(names(find('ANA cafe').hits)).toEqual(['A']);
    expect(find('café').total).toBe(2);
    expect(names(find('cafe -ana').hits)).toEqual(['B']);
  });

  it('ranks title, alias, heading, tag and text in this order', () => {
    const find = vault({
      'Text.md': 'About pricing.',
      'Tag.md': '#pricing',
      'Heading.md': '# On pricing\n',
      'Alias.md': '---\naliases: [Pricing]\n---\n',
      'Pricing ideas.md': '',
      'Pricing.md': '',
    });
    expect(names(find('pricing').hits)).toEqual(['Pricing', 'Pricing ideas', 'Alias', 'Heading', 'Tag', 'Text']);
  });

  it('prefers whole words, recent notes and connected notes', () => {
    expect(names(vault({ 'Smart.md': 'x', 'Art.md': 'x' })('art').hits)).toEqual(['Art', 'Smart']);
    expect(names(vault({ 'New.md': 'plan', 'Old.md': 'plan' })('plan').hits)).toEqual(['New', 'Old']);
    const find = vault({ 'Lone.md': 'plan', 'Hub.md': 'plan [[A]] [[B]] [[C]]', 'A.md': '', 'B.md': '', 'C.md': '' });
    expect(names(find('plan').hits)).toEqual(['Hub', 'Lone']);
  });

  it('finds phrases, also through bold text and links', () => {
    const find = vault({ 'A.md': 'the **best** plan', 'B.md': 'the plan is best', 'C.md': 'the best plan of [[Acme Foods|Acme]] today' });
    expect(names(find('"best plan"').hits).sort()).toEqual(['A', 'C']);
    expect(marked(find('"best plan"').hits.find((hit) => hit.title === 'A')!.snippets[0]!)).toEqual(['best plan']);
    expect(names(find('"of acme today"').hits)).toEqual(['C']);
  });

  it('filters by tag, area, folder, open tasks, links and lonely notes', () => {
    const find = vault({
      'Sales/Deals/Acme.md': '#customer/large\n- [ ] Send the offer\n- [x] Call',
      'Sales/Done.md': '- [x] Finished [[Acme]]',
      'Product/Roadmap.md': '#customers',
      'Templates/Call.md': '- [ ] Example #customer',
    });
    expect(names(find('tag:customer').hits)).toEqual(['Acme', 'Call']);
    expect(names(find('#custom').hits).length).toBe(3);
    expect(names(find('area:sales').hits)).toEqual(['Acme', 'Done']);
    expect(names(find('in:deals').hits)).toEqual(['Acme']);
    expect(names(find('in:Sales -in:Deals').hits)).toEqual(['Done']);
    expect(names(find('is:task').hits)).toEqual(['Acme']);
    expect(find('is:task').hits[0]!.snippets).toEqual([{ line: 2, text: 'Send the offer', ranges: [] }]);
    expect(names(find('is:orphan').hits)).toEqual(['Roadmap']);
    expect(names(find('has:link').hits)).toEqual(['Done']);
  });

  it('shows readable lines with their number in the file', () => {
    const find = vault({ 'Sales/A.md': `---\nstatus: open\n---\n\n## The offer\n\n- [ ] Send **Ána** the [offer](https://x.example/ana)\n\n${'word '.repeat(80)}ana ${'more '.repeat(80)}` });
    const [hit] = find('ana offer').hits;
    expect(hit!.snippets.map((snippet) => snippet.line)).toEqual([5, 7, 9]);
    expect(hit!.snippets[1]!.text).toBe('Send Ána the offer');
    expect(marked(hit!.snippets[1]!)).toEqual(['Ána', 'offer']);
    expect(hit!.snippets[2]!.text.length).toBeLessThan(190);
    expect(marked(hit!.snippets[2]!)).toEqual(['ana']);
    expect(find('status').hits[0]!.snippets[0]).toMatchObject({ line: 2, text: 'status: open' });
    expect(find('x.example').hits[0]!.snippets[0]!.line).toBe(7);
  });

  it('counts all notes but answers with as many as asked', () => {
    const find = vault(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`N${i}.md`, 'same'])));
    expect(find('same', 5)).toMatchObject({ total: 30, hits: { length: 5 } });
  });

  it('reads odd input as words', () => {
    const find = vault({ 'A.md': 'a (b) [c] \\ .* $x 🙂 İstanbul' });
    for (const query of ['', '   ', '"', '-', '""', '-"', 'tag:', '#', ':', '(', '[', '\\', '.*+?^${}()|', '\u0000', '"'.repeat(400), 'tag:"', '-tag:x', 'İ', '🙂', '\ud83d', 'a'.repeat(5000)]) {
      expect(() => find(query)).not.toThrow();
    }
    expect(find('.*').total).toBe(1);
    expect(find('.+').total).toBe(0);
    expect(find('(b)').total).toBe(1);
  });

  it('answers quickly for 2,000 notes', () => {
    const body = 'We talked about the plan for next quarter and what customers need from it.\n'.repeat(20);
    const find = vault(Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`Sales/Note ${i}.md`, `# Note ${i}\n\n${body}- [ ] Task ${i} #tag${i % 9}\n`])));
    find('warm up');
    const start = performance.now();
    for (const query of ['plan', 'customers quarter', '"next quarter" note', 'is:task tag:tag3', 'nothing here']) find(query);
    // Usually about 15 ms each. Slow computers get plenty of room.
    expect((performance.now() - start) / 5).toBeLessThan(250);
  });
});
