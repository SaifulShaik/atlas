import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { makeResolver } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { addRelated, linkName, mergeInto, retarget, taskFromNote } from '../../shared/tidy.ts';

const note = (path: string, content: string) => ({ meta: parseNote({ path, content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS }), content });
const resolve = makeResolver([{ path: 'Sales/Acme Foods.md', aliases: [] }, { path: 'Sales/Plan.md', aliases: [] }, { path: 'Product/Plan.md', aliases: [] }, { path: 'Inbox/Call.md', aliases: [] }]);

describe('fixing links', () => {
  it('changes only the wrong ones and keeps labels', () => {
    const fix = (source: string) => retarget(source, 'Product/X.md', (target) => target.toLowerCase() === 'acme food', 'Sales/Acme Foods.md', resolve);
    expect(fix('[[Acme Food|them]] [[Plan]] `[[Acme Food]]` [a](acme%20food.md)')).toBe('[[Acme Foods|them]] [[Plan]] `[[Acme Food]]` [a](../Sales/Acme%20Foods.md)');
  });

  it('writes the folder when two notes share a name', () => {
    expect(linkName('Sales/Plan.md', 'Product/X.md', resolve)).toBe('Sales/Plan');
    expect(linkName('Sales/Plan.md', 'Sales/X.md', resolve)).toBe('Plan');
  });

  it('adds related notes on one line', () => {
    const once = addRelated('Text\n', 'A');
    expect(once).toBe('Text\n\nRelated: [[A]]\n');
    expect(addRelated(once, 'B')).toBe('Text\n\nRelated: [[A]], [[B]]\n');
  });
});

describe('merging', () => {
  const call = note('Inbox/Call.md', '---\ntags: [lead]\nphone: 123\n---\nCall\n\nSee [the plan](../Sales/Plan.md) #hot');

  it('keeps the text, tags and properties, and links that still work', () => {
    expect(mergeInto('Customer.\n', 'Sales/Acme Foods.md', call, '[[2026-03-01]]', resolve)).toBe('Customer.\n\n## Call\n\nWritten on [[2026-03-01]].\n\n- phone: 123\n\n#lead\n\nSee [the plan](Plan.md) #hot\n');
  });

  it('turns a note into a task and indents the rest', () => {
    expect(taskFromNote({ text: 'Ring Acme', due: '2026-03-02', high: false }, 'Daily/2026-03-01.md', note('Inbox/Call.md', 'Call\n\nShe likes mornings.\nNot Mondays.'), resolve)).toBe('- [ ] Ring Acme due:2026-03-02\n  She likes mornings.\n  Not Mondays.');
    expect(taskFromNote({ text: 'Call', due: null, high: false }, 'Daily/2026-03-01.md', note('Inbox/Call.md', 'Call\n'), resolve)).toBe('- [ ] Call');
  });
});
