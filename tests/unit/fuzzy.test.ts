import { describe, expect, it } from 'vitest';
import { closest, fold, makeFinder, type Findable } from '../../shared/fuzzy.ts';
import { random } from '../helpers/sample.ts';

const find = (query: string, items: (string | Findable)[], now = 0): string[] =>
  makeFinder(items.map((item) => (typeof item === 'string' ? { name: item } : item)), (item) => item)(query, 50, now).map(({ item }) => item.name);

/** The name with the matched letters in brackets. */
const marked = (query: string, name: string): string | undefined => {
  const [hit] = makeFinder([name], (text) => ({ name: text }))(query);
  if (!hit) return undefined;
  let text = '';
  let last = 0;
  for (const [start, end] of hit.ranges) {
    text += `${name.slice(last, start)}[${name.slice(start, end)}]`;
    last = end;
  }
  return text + name.slice(last);
};

describe('what matches', () => {
  it('finds the start of words, missing letters and parts of words', () => {
    expect(marked('gq', 'Goals for this quarter')).toBe('[G]oals for this [q]uarter');
    expect(marked('prcng', 'Pricing')).toBe('[Pr]i[c]i[ng]');
    expect(marked('board', 'Onboarding flow')).toBe('On[board]ing flow');
    expect(marked('roadmap', 'Road map 2027')).toBe('[Road] [map] 2027');
    expect(marked('nl', 'ourNewsLetter')).toBe('our[N]ews[L]etter');
  });

  it('takes the words in any order', () => {
    expect(marked('plan launch', 'Launch plan')).toBe('[Launch] [plan]');
    expect(find('plan pizza', ['Launch plan'])).toEqual([]);
  });

  it('does not jump into the middle of another word', () => {
    expect(find('plan', ['Purple elephant'])).toEqual([]);
    expect(find('ts', ['Notes'])).toEqual([]);
  });

  it('ignores case and accents, and keeps the marks in the right place', () => {
    expect(marked('muller', 'Café Müller')).toBe('Café [Müller]');
    expect(marked('MÜLLER', 'Cafe Muller')).toBe('Cafe [Muller]');
    expect(marked('soren', '🌱 Søren')).toBe('🌱 [Søren]');
  });

  it('finds other names and places, and says which name it was', () => {
    const items = [{ name: 'Acme Foods', also: ['Big customer'], place: 'Sales' }, { name: 'Pricing', place: 'Strategy' }, { name: 'Pricing', place: 'Sales' }];
    const finder = makeFinder(items, (item) => item);
    expect(finder('customer')).toMatchObject([{ item: items[0], also: 'Big customer', ranges: [] }]);
    expect(finder('sales pri').map(({ item }) => item.place)).toEqual(['Sales']);
    expect(finder('sales/pri').map(({ item }) => item.place)).toEqual(['Sales']);
  });

  it('survives odd input', () => {
    for (const query of ['', '   ', '\\', '(((', '[a-z]+$', '\0', '\ud83d', 'a'.repeat(5000), '한국어', '💡💡']) {
      expect(() => find(query, ['Plan', '', '한국어 노트', '💡 Ideas', 'x'.repeat(4000)])).not.toThrow();
    }
    expect(find('한국', ['한국어 노트', '하늘'])).toEqual(['한국어 노트']);
  });
});

describe('what comes first', () => {
  it('prefers the exact name, then a start, then the inside of a word', () => {
    expect(find('plan', ['Explanation', 'Test plan', 'Plan', 'Plans for May'])).toEqual(['Plan', 'Plans for May', 'Test plan', 'Explanation']);
  });

  it('prefers letters in a row to letters far apart', () => {
    expect(find('team', ['The entire annual meeting', 'Our team'])[0]).toBe('Our team');
  });

  it('prefers short names', () => {
    expect(find('budget', ['Budget for the second half of the year', 'Budget 2027'])[0]).toBe('Budget 2027');
  });

  it('prefers recent notes when names are equally good', () => {
    const now = Date.UTC(2026, 0, 31);
    const items = [{ name: 'Call notes A', time: now - 90 * 86_400_000 }, { name: 'Call notes B', time: now - 3_600_000 }];
    expect(find('call', items, now)[0]).toBe('Call notes B');
    expect(find('call notes a', items, now)[0]).toBe('Call notes A');
  });

  it('counts the name more than the place', () => {
    expect(find('sales', [{ name: 'Pricing', place: 'Sales' }, { name: 'Sales script', place: 'Marketing' }])[0]).toBe('Sales script');
  });
});

describe('typos', () => {
  const names = ['Strategy', 'Pricing models', 'Runway', 'Onboarding week'];

  it('finds names that look alike', () => {
    expect(closest('startegy', names, (name) => name)[0]).toBe('Strategy');
    expect(closest('pricign', names, (name) => name)[0]).toBe('Pricing models');
    expect(closest('zebra', names, (name) => name)).toEqual([]);
    expect(closest('a', names, (name) => name)).toEqual([]);
  });
});

describe('fold', () => {
  it('keeps the length of any text', () => {
    for (const text of ['Straße İstanbul ΟΔΟΣ', 'Ångström ﬁ 한국어', '👩‍🚀 e\u0301', 'ǅ ŉ']) expect(fold(text)).toHaveLength(text.length);
    expect(fold('ÉTÉ Łódź')).toBe('ete lodz');
  });
});

it('ranks 2,000 names well within a frame', () => {
  const next = random(1);
  const words = 'pricing plan roadmap customer call budget hiring launch team review metrics onboarding'.split(' ');
  const names = Array.from({ length: 2000 }, (_, i) => `${words[Math.floor(next() * 12)]} ${words[Math.floor(next() * 12)]} ${words[Math.floor(next() * 12)]} ${i}`);
  const finder = makeFinder(names, (name) => ({ name, place: 'Sales/Customers' }));
  finder('warm up');
  const start = performance.now();
  for (const query of ['p', 'pr', 'pri', 'plan bud', 'cust call']) expect(finder(query).length).toBeGreaterThan(0);
  // A few milliseconds each on a laptop. The limit leaves room for slow computers.
  expect((performance.now() - start) / 5).toBeLessThan(60);
});
