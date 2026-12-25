import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { buildGraph, followMoves, makeResolver, relativePath } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';

const note = (path: string, content = '') => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS });

describe('resolving links', () => {
  const resolve = makeResolver([
    { path: 'Sales/Plan.md', aliases: [] },
    { path: 'Marketing/Plan.md', aliases: [] },
    { path: 'Strategy/2026/Pricing.md', aliases: ['Price list'] },
  ]);

  it('ignores case and the .md ending', () => {
    expect(resolve('pricing.MD')).toBe('Strategy/2026/Pricing.md');
  });

  it('prefers a note in the same folder', () => {
    expect(resolve('Plan', 'Sales/Acme.md')).toBe('Sales/Plan.md');
    expect(resolve('Plan', 'Marketing/Acme.md')).toBe('Marketing/Plan.md');
  });

  it('accepts part of a path, a relative path and an alias', () => {
    expect(resolve('2026/Pricing')).toBe('Strategy/2026/Pricing.md');
    expect(resolve('../Marketing/Plan', 'Sales/Acme.md')).toBe('Marketing/Plan.md');
    expect(resolve('price list')).toBe('Strategy/2026/Pricing.md');
  });

  it('returns null for unknown notes', () => {
    expect(resolve('Nope')).toBeNull();
    expect(resolve('')).toBeNull();
  });
});

describe('graph', () => {
  const graph = buildGraph([
    note('A.md', '[[B]] [[B]] [[Missing]] ![[photo.png]] [[A]]'),
    note('B.md', '[[A]]'),
    note('C.md'),
  ]);

  it('collects links, backlinks and broken links', () => {
    expect(graph.out.get('A.md')).toEqual(['B.md']);
    expect(graph.back.get('B.md')).toHaveLength(2);
    expect(graph.broken).toEqual([{ from: 'A.md', target: 'Missing', line: 1 }]);
  });

  it('counts each neighbour once', () => {
    expect(['A.md', 'B.md', 'C.md'].map(graph.degree)).toEqual([1, 1, 0]);
  });
});

describe('moving notes', () => {
  const move = (source: string, at: string, from: string, to: string, others: string[] = [], atAfter = at) => {
    const before = [at, from, ...others].filter((p, i, all) => all.indexOf(p) === i);
    const after = before.map((p) => (p === from ? to : p === at ? atAfter : p));
    const plain = (paths: string[]) => paths.map((path) => ({ path, aliases: [] }));
    return followMoves(source, { before: at, after: atAfter }, new Map([[from, to]]), makeResolver(plain(before)), makeResolver(plain(after)));
  };

  it('renames short links and keeps labels and headings', () => {
    expect(move('[[Old]] [[Old#Part|label]] `[[Old]]`', 'X.md', 'Old.md', 'New.md')).toBe('[[New]] [[New#Part|label]] `[[Old]]`');
  });

  it('leaves short links alone when only the folder changes', () => {
    expect(move('[[Plan]]', 'X.md', 'Inbox/Plan.md', 'Sales/Plan.md')).toBe('[[Plan]]');
  });

  it('uses the full path when the short name is no longer unique', () => {
    expect(move('[[Old]]', 'Sales/X.md', 'Old.md', 'Marketing/Plan.md', ['Sales/Plan.md'])).toBe('[[Marketing/Plan]]');
  });

  it('updates relative Markdown links, also when the note itself moves', () => {
    expect(move('[a](Old.md)', 'Sales/X.md', 'Sales/Old.md', 'Product/New one.md')).toBe('[a](../Product/New%20one.md)');
    const source = '[a](Plan.md)';
    const paths = [{ path: 'Sales/X.md', aliases: [] }, { path: 'Sales/Plan.md', aliases: [] }];
    const later = [{ path: 'People/X.md', aliases: [] }, { path: 'Sales/Plan.md', aliases: [] }];
    expect(
      followMoves(source, { before: 'Sales/X.md', after: 'People/X.md' }, new Map([['Sales/X.md', 'People/X.md']]), makeResolver(paths), makeResolver(later)),
    ).toBe('[a](../Sales/Plan.md)');
  });
});

describe('relativePath', () => {
  it('walks up and down', () => {
    expect(relativePath('a/b', 'a/c/d.md')).toBe('../c/d.md');
    expect(relativePath('', 'a.md')).toBe('a.md');
    expect(relativePath('a', 'a/b.md')).toBe('b.md');
  });
});
