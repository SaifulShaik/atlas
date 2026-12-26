import { describe, expect, it } from 'vitest';
import { MOST, ringAt, wantedReminders } from '../../server/phone/wanted.ts';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { parseNote } from '../../shared/parse.ts';

const today = '2026-03-04';
const parse = (path: string, content: string) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS });
const sub = (props: string): string => `---\ntype: subscription\n${props}\n---\n`;
const want = (notes: Record<string, string>, tasks = true, workspace = 'aaaa') =>
  wantedReminders(Object.entries(notes).map(([path, content]) => parse(path, content)), { settings: DEFAULT_SETTINGS, workspace, today, tasks });

describe('what the phone is told', () => {
  it('names the thing, the amount and the day in one line', () => {
    expect(want({ 'Operations/Phone cards.md': sub('price: 116\ncurrency: GBP\nevery: year\nnext: 2026-03-20') })).toEqual([{ key: expect.stringMatching(/^aaaa\.[a-f\d]{24}$/), title: 'Phone cards: payment, £116, 20 Mar', date: '2026-03-20', from: '2026-03-17' }]);
  });

  it('takes trials and last days to cancel, and nothing that is far away', () => {
    const titles = want({ 'A.md': sub('status: trial\nnext: 2026-03-10'), 'B.md': sub('every: month\nnext: 2026-03-30\nnotice days: 14'), 'C.md': sub('every: year\nnext: 2026-12-01') }).map(({ title }) => title);
    expect(titles).toEqual(expect.arrayContaining(['A: trial ends, 10 Mar', 'B: last day to cancel, 16 Mar', 'B: payment, 30 Mar']));
    expect(titles.filter((title) => title.startsWith('C'))).toEqual([]);
  });

  it('takes tasks only when asked, without marks, and none that are done, late or in a template', () => {
    const notes = { 'Sales/A.md': '- [ ] Ring **[[People/Ana|Ana]]** due:2026-03-09\n- [x] Old due:2026-03-09\n- [ ] Late due:2026-03-01\n- [ ] Some day\n', 'Templates/T.md': '- [ ] Example due:2026-03-09\n' };
    expect(want(notes, false)).toEqual([]);
    expect(want(notes)).toMatchObject([{ title: 'Ring Ana', date: '2026-03-09', from: '2026-03-09' }]);
  });

  it('keeps the key when a note moves, and tells workspaces, days and twins apart', () => {
    const task = '- [ ] Ring Ana due:2026-03-09\n';
    const key = (notes: Record<string, string>, workspace?: string) => want(notes, true, workspace)[0]!.key;
    expect(key({ 'Inbox/A.md': task })).toBe(key({ 'Sales/B.md': task }));
    expect(key({ 'Inbox/A.md': task }, 'bbbb')).not.toBe(key({ 'Inbox/A.md': task }));
    expect(key({ 'Inbox/A.md': task.replace('09', '10') })).not.toBe(key({ 'Inbox/A.md': task }));
    expect(new Set(want({ 'A.md': task, 'B.md': task }).map((one) => one.key)).size).toBe(2);
  });

  it('gives plain words only, and not too many', () => {
    const odd = want({ 'A.md': `- [ ] Pay\u202E \u0007now ${'x'.repeat(500)} due:2026-03-09\n` })[0]!.title;
    expect(odd).toMatch(/^Pay now x+$/);
    expect(odd.length).toBeLessThanOrEqual(200);
    const many = Array.from({ length: MOST + 20 }, (_, i) => `- [ ] Task ${i} due:2026-03-09`).join('\n');
    expect(want({ 'A.md': many })).toHaveLength(MOST);
  });
});

describe('when it rings', () => {
  const at = (time: string): Date => new Date(`2026-03-04T${time}:00`);
  it('rings on the first day of warning', () => expect(ringAt({ from: '2026-03-17', date: '2026-03-20' }, '09:00', at('12:00'))).toBe('2026-03-17T09:00'));
  it('rings at the next chance when that day has passed', () => {
    expect(ringAt({ from: '2026-03-01', date: '2026-03-20' }, '09:00', at('08:59'))).toBe('2026-03-04T09:00');
    expect(ringAt({ from: '2026-03-01', date: '2026-03-20' }, '09:00', at('09:00'))).toBe('2026-03-05T09:00');
  });
  it('never rings after the day itself', () => expect(ringAt({ from: '2026-03-01', date: '2026-03-04' }, '09:00', at('12:00'))).toBe('2026-03-04T09:00'));
});
