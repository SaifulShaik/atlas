import { describe, expect, it } from 'vitest';
import { findMentions, linkMention, linkQuote, quoteOf } from '../../client/features/notes/panel/mentions.ts';

const quote = (line: string, part: string): string => {
  const at = line.indexOf(part);
  const { text, range } = quoteOf(line, at, at + part.length);
  return `${text.slice(0, range[0])}<${text.slice(...range)}>${text.slice(range[1])}`;
};
const linked = (line: string, target = 'Acme'): string | null => {
  const found = linkQuote(line, (link) => link.target.endsWith(target));
  return found && `${found.text.slice(0, found.range[0])}<${found.text.slice(...found.range)}>${found.text.slice(found.range[1])}`;
};
const mentions = (source: string, ...names: string[]): string[] => findMentions(source, names).map(({ line, source: text, start, end }) => `${line}:${text.slice(start, end)}`);

describe('the sentence around a link', () => {
  it('reads without Markdown marks', () => {
    expect(linked('- [ ] Ask **[[Sales/Acme|the bakery]]** about *prices* due:2026-01-31')).toBe('Ask <the bakery> about prices');
    expect(linked('## Talks with [[Acme#Prices]]')).toBe('Talks with <Acme, Prices>');
    expect(linked('| Shop | [[Acme]] | 12 |')).toBe('Shop, <Acme>, 12');
    expect(linked('> See [their page](../Sales/Acme.md) first')).toBe('See <their page> first');
    expect(linked('Nothing here, `[[Acme]]` is code')).toBeNull();
  });

  it('cuts long lines at sentences, and long sentences at words', () => {
    const long = `${'One thing after another happened that week. '.repeat(4)}Then [[Acme]] called about the order. ${'Nobody knew why. '.repeat(6)}`;
    expect(linked(long)).toBe('Then <Acme> called about the order.');
    const endless = `${'word '.repeat(60)}[[Acme]]${' word'.repeat(60)}`;
    const result = linked(endless)!;
    expect(result.length).toBeLessThan(165);
    expect(result).toMatch(/^…word .*<Acme> .*word…$/);
  });

  it('keeps the words that were found', () => {
    expect(quote('We met acme foods on Monday.', 'acme foods')).toBe('We met <acme foods> on Monday.');
  });
});

describe('mentions without a link', () => {
  it('finds whole words in any case, and other names', () => {
    expect(mentions('Acme Foods called.\nThen acme foods wrote. The Bakery too.\nAcme Foodstuff is another company.', 'Acme Foods', 'the bakery')).toEqual(['1:Acme Foods', '2:acme foods', '2:The Bakery']);
    expect(mentions('Über Café Zoë, nicht Café Zoës', 'Café Zoë')).toEqual(['1:Café Zoë']);
    expect(mentions('C++ (draft) and more', 'C++ (draft)')).toEqual(['1:C++ (draft)']);
  });

  it('skips links, code, addresses, tags and properties', () => {
    const source = [
      '---',
      'customer: Acme',
      '---',
      '[[Acme]] and [[Sales/Acme|Acme]] and [Acme](Acme.md) and `Acme`',
      'https://example.com/Acme and hello@acme.com and #Acme',
      '```',
      'Acme',
      '```',
      'But Acme here.',
    ].join('\n');
    expect(mentions(source, 'Acme')).toEqual(['9:Acme']);
  });

  it('takes short names only as they are written, and never dates or numbers', () => {
    expect(mentions('It is what it is, says IT.', 'IT')).toEqual(['1:IT']);
    expect(mentions('due 2026-01-31, room 12, plan A', '2026-01-31', '12', 'A')).toEqual([]);
  });

  it('become links, also after other lines moved', () => {
    const source = 'We met acme foods.\n| Acme Foods | acme foods |\n';
    const [first, second, third] = findMentions(source, ['Acme Foods']);
    expect(linkMention(source, first!, 'Acme Foods')).toBe('We met [[Acme Foods|acme foods]].\n| Acme Foods | acme foods |\n');
    expect(linkMention(source, second!, 'Acme Foods')).toBe('We met acme foods.\n| [[Acme Foods]] | acme foods |\n');
    expect(linkMention(source, third!, 'Sales/Acme Foods')).toBe('We met acme foods.\n| Acme Foods | [[Sales/Acme Foods\\|acme foods]] |\n');
    expect(linkMention(`New line.\n${source}`, first!, 'Acme Foods')).toBe(`New line.\n${source.replace('acme foods.', '[[Acme Foods|acme foods]].')}`);
    expect(linkMention('We never met acme foods.', first!, 'Acme Foods')).toBeNull();
    expect(linkMention('We met acme foods.\r\nMore.\r\n', first!, 'Acme Foods')).toBe('We met [[Acme Foods|acme foods]].\r\nMore.\r\n');
  });
});
