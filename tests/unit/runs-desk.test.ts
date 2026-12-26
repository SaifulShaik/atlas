import { describe, expect, it } from 'vitest';
import type { Run } from '../../shared/types.ts';
import { compareTexts, compareWords, type CompareRow } from '../../client/features/review/compare.ts';
import { duration, money, newAddresses, newerVersion, runTitle, statusText, withoutRemoteImages } from '../../client/features/review/draft.ts';

const show = (rows: CompareRow[]): string[] =>
  rows.map((row) => (row.kind === 'fold' ? `~${row.lines.length}` : `${{ same: ' ', added: '+', removed: '-' }[row.kind]}${row.pieces.map(({ text, changed }) => (changed ? `[${text}]` : text)).join('')}`));

describe('comparing two versions of a note', () => {
  it('marks the words that changed', () => {
    const { rows, added, removed } = compareTexts('The price is 20 a month.\n', 'The price is 24 a month.\n');
    expect(show(rows)).toEqual(['-The price is [20] a month.', '+The price is [24] a month.']);
    expect([added, removed]).toEqual([1, 1]);
  });
  it('folds long parts that stay the same', () => {
    const lines = Array.from({ length: 20 }, (_, at) => `Line ${at}`);
    const { rows } = compareTexts(lines.join('\n'), [...lines, 'New'].join('\n'));
    expect(show(rows)).toEqual(['~17', ' Line 17', ' Line 18', ' Line 19', '+New']);
  });
  it('does not call a missing last line break or Windows line ends a change', () => {
    expect(compareTexts('One\r\nTwo', 'One\nTwo\n')).toMatchObject({ added: 0, removed: 0 });
  });
  it('copes with empty texts', () => {
    expect(show(compareTexts('', 'New\n').rows)).toEqual(['+New']);
    expect(show(compareTexts('Old\n', '').rows)).toEqual(['-Old']);
    expect(compareTexts('', '').rows).toEqual([]);
  });
  it('leaves lines alone that have nothing in common, and very long ones', () => {
    expect(compareWords('Call the harbour', 'Seven new clocks').before).toEqual([{ text: 'Call the harbour', changed: false }]);
    const long = 'word '.repeat(2000);
    expect(compareWords(long, `${long}more`).after).toHaveLength(1);
  });
});

describe('what a draft may do in the preview', () => {
  it('turns pictures from the web into links, and keeps the ones in the vault', () => {
    expect(withoutRemoteImages('![a](https://example.com/a.png) ![b](//example.com/b) ![c](files/c.png)')).toBe('[a](https://example.com/a.png) [b](//example.com/b) ![c](files/c.png)');
    expect(withoutRemoteImages('![a][ref] ![a](<https://example.com/a>)')).toBe('[a][ref] [a](<https://example.com/a>)');
    expect(withoutRemoteImages('<IMG src=x> <iframe src=y></iframe> <b>bold</b>')).toBe('&lt;IMG src=x> &lt;iframe src=y>&lt;/iframe> <b>bold</b>');
  });
  it('lists the web addresses that are new', () => {
    const before = 'See https://example.com/old.';
    expect(newAddresses('https://example.com/old and (https://example.com/new). https://example.com/new', before)).toEqual(['https://example.com/new']);
    expect(newAddresses('None', null)).toEqual([]);
  });
});

describe('the words of the desk', () => {
  const run = (more: Partial<Run>): Run => ({ id: 'a', status: 'waiting', skillName: 'Price check', draft: null, savedPath: null, revises: null, ...more }) as Run;
  it('says that a draft was replaced only when a newer one stands in for it', () => {
    const old = run({ status: 'rejected' });
    expect(statusText(old, [old])).toBe('Discarded');
    expect(statusText(old, [old, run({ id: 'b', revises: 'a', status: 'failed' })])).toBe('Discarded');
    expect(newerVersion(old, [old, run({ id: 'b', revises: 'a' })])?.id).toBe('b');
    expect(statusText(old, [old, run({ id: 'b', revises: 'a' })])).toBe('Replaced');
  });
  it('names a run after its note', () => {
    expect(runTitle(run({}))).toBe('Price check');
    expect(runTitle(run({ savedPath: 'Strategy/Small places.md' }))).toBe('Small places');
  });
  it('writes money and time the way people do', () => {
    expect([0, 0.004, 0.126].map(money)).toEqual(['$0', 'less than $0.01', '$0.13']);
    expect([-5, 59_400, 125_000].map(duration)).toEqual(['0 s', '59 s', '2 min 5 s']);
  });
});
