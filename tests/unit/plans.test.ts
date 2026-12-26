import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { parseNote } from '../../shared/parse.ts';
import { latestPlan, leftOver, movedLine, nextMonday, planEnd } from '../../shared/plans.ts';
import { parseTaskLine } from '../../shared/tasks.ts';

const folders = { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' };
const note = (path: string, content: string, modified = 1) => parseNote({ path, content, created: 1, modified, rev: 'x', areas: DEFAULT_AREAS });
const plan = (from: string, to: string, body = ''): string => `---\ntype: marketing-plan\nfrom: ${from}\nto: ${to}\n---\n${body}`;

it('begins on a Monday and lasts whole weeks', () => {
  expect(nextMonday('2031-03-03')).toBe('2031-03-03');
  expect(nextMonday('2031-03-04')).toBe('2031-03-10');
  expect(nextMonday('2031-03-09')).toBe('2031-03-10');
  expect(planEnd('2031-03-10', 'week')).toBe('2031-03-16');
  expect(planEnd('2031-03-10', 'month')).toBe('2031-04-06');
});

describe('the last plan', () => {
  const tasks = '- [ ] Write the letter due:2031-03-04\n- [x] Ask Ana due:2031-03-05\n- [ ] Send it due:2031-03-12\n- [ ] Find a photo\n';
  const notes = [note('Marketing/One.md', plan('2031-02-03', '2031-02-09')), note('Marketing/Two.md', plan('2031-03-03', '2031-03-09', tasks)), note('Marketing/Broken.md', plan('soon', 'later')), note('Templates/Plan.md', plan('2032-01-01', '2032-01-07'))];

  it('is the one that ends last, and never a template', () => {
    expect(latestPlan(notes, { folders })).toMatchObject({ note: { title: 'Two' }, from: '2031-03-03', to: '2031-03-09' });
    expect(latestPlan([], { folders })).toBeNull();
  });

  it('leaves over what nobody ticked before the new one begins', () => {
    expect(leftOver(latestPlan(notes, { folders }), '2031-03-10').map(({ text }) => text)).toEqual(['Write the letter', 'Find a photo']);
    expect(leftOver(null, '2031-03-10')).toEqual([]);
  });
});

it('a task that goes on elsewhere is no open task any more', () => {
  const line = '  - [ ] Write the letter due:2031-03-04';
  const moved = movedLine(line, 'Week of 10 March')!;
  expect(moved).toBe('  - [>] Write the letter due:2031-03-04 (goes on in [[Week of 10 March]])');
  expect(parseTaskLine(moved)).toBeNull();
  for (const other of ['- [x] Done', '- [>] Moved', 'Text', '- Item']) expect(movedLine(other, 'X')).toBeNull();
});
