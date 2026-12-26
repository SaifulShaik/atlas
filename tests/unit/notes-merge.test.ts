import { describe, expect, it } from 'vitest';
import { changesBetween, mergeTexts, sideBySide } from '../../client/features/notes/merge.ts';
import { random } from '../helpers/sample.ts';

const text = (...lines: string[]): string => lines.join('\n');
const base = text('# Plan', '', 'First point.', 'Second point.', 'Third point.', '');

describe('merging two versions', () => {
  it('takes the only side that changed', () => {
    expect(mergeTexts(base, base, `${base}more`)).toBe(`${base}more`);
    expect(mergeTexts(base, `${base}more`, base)).toBe(`${base}more`);
  });

  it('keeps both when they touch different lines, also when the lines are neighbours', () => {
    const mine = base.replace('First point.', 'First point, longer.');
    const theirs = base.replace('Second point.', 'Second point, checked.');
    expect(mergeTexts(base, mine, theirs)).toBe(text('# Plan', '', 'First point, longer.', 'Second point, checked.', 'Third point.', ''));
  });

  it('keeps added and removed lines from both sides', () => {
    const mine = text('# Plan', '', 'New start.', 'First point.', 'Second point.', 'Third point.', '');
    const theirs = text('# Plan', '', 'First point.', 'Second point.', '', 'The end.');
    expect(mergeTexts(base, mine, theirs)).toBe(text('# Plan', '', 'New start.', 'First point.', 'Second point.', '', 'The end.'));
  });

  it('puts text added right before a changed line in front of it', () => {
    const mine = base.replace('Second point.', 'Inserted.\nSecond point.');
    const theirs = base.replace('Second point.', 'Second point!');
    const merged = text('# Plan', '', 'First point.', 'Inserted.', 'Second point!', 'Third point.', '');
    expect(mergeTexts(base, mine, theirs)).toBe(merged);
    expect(mergeTexts(base, theirs, mine)).toBe(merged);
  });

  it('accepts the same change on both sides', () => {
    const both = base.replace('Second', '2nd');
    expect(mergeTexts(base, both, both)).toBe(both);
    expect(mergeTexts(base, `${both}\nmine`, both)).toBe(`${both}\nmine`);
  });

  it('never picks a side when both changed the same line, or added different text in the same place', () => {
    expect(mergeTexts(base, base.replace('Second', 'My'), base.replace('Second', 'Their'))).toBeNull();
    expect(mergeTexts(base, `${base}mine`, `${base}theirs`)).toBeNull();
    expect(mergeTexts(base, base.replace('Second point.\n', ''), base.replace('Second', 'Changed'))).toBeNull();
    expect(mergeTexts('', 'mine', 'theirs')).toBeNull();
  });

  it('never loses a line that one side added', () => {
    const next = random(7);
    const pick = (max: number): number => Math.floor(next() * max);
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i % 11}`);
    const change = (name: string): { text: string; added: string[] } => {
      const copy = [...lines];
      const added: string[] = [];
      for (let i = 0; i < 1 + pick(4); i++) {
        const line = `${name} ${i}`;
        added.push(line);
        copy.splice(pick(copy.length), pick(3), line);
      }
      return { text: copy.join('\n'), added: added.filter((line) => copy.includes(line)) };
    };
    let merges = 0;
    for (let round = 0; round < 300; round++) {
      const [mine, theirs] = [change('mine'), change('theirs')];
      const merged = mergeTexts(lines.join('\n'), mine.text, theirs.text);
      if (merged === null) continue;
      merges++;
      for (const line of [...mine.added, ...theirs.added]) expect(merged.split('\n')).toContain(line);
    }
    expect(merges).toBeGreaterThan(50);
  });
});

describe('changes for the editor', () => {
  const apply = (before: string, after: string): string => {
    let result = before;
    for (const { from, to, insert } of changesBetween(before, after).toReversed()) result = result.slice(0, from) + insert + result.slice(to);
    return result;
  };

  it('turns one text into the other', () => {
    const samples = ['', 'a', '\n', 'a\n', 'a\nb', 'a\nb\n', 'b', 'a\n\nb', '\na\nb\nc', 'c\nb\na', 'a\nx\nc\n', '\n\n\n'];
    for (const before of samples) for (const after of samples) expect(apply(before, after), JSON.stringify([before, after])).toBe(after);
  });

  it('touches only the words that changed', () => {
    expect(changesBetween('one\ntwo words\nthree', 'one\ntwo new words\nthree')).toEqual([{ from: 8, to: 8, insert: 'new ' }]);
  });
});

describe('two versions next to each other', () => {
  it('lines up what is the same', () => {
    expect(sideBySide('a\nb\nc', 'a\nx\ny\nc')).toEqual([
      { mine: 'a', theirs: 'a', same: true },
      { mine: 'b', theirs: 'x', same: false },
      { mine: null, theirs: 'y', same: false },
      { mine: 'c', theirs: 'c', same: true },
    ]);
  });
});
