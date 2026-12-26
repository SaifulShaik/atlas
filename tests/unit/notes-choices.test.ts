import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { makeResolver } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { dayChoices, fillTemplate, headingChoices, noteChoices, tagChoices, wantedIn } from '../../client/features/notes/editor/choices.ts';

const files: Record<string, string> = {
  'Sales/Acme Foods.md': '---\naliases: [The bakery]\ntags: [customer]\n---\n## What they need\n\n## Prices | 2027\n',
  'Sales/Deals/Pricing.md': '#customer #idea',
  'Strategy/Pricing.md': '#idea/big',
  'Strategy/Goals.md': '',
  'Templates/Call.md': '',
  'Inbox/Here.md': 'Half a #cust',
};
const notes = new Map(Object.entries(files).map(([path, content], i) => [path, parseNote({ path, content, created: 0, modified: i, rev: 'x', areas: DEFAULT_AREAS })]));
const vault = { notes, areas: DEFAULT_AREAS, templates: 'Templates', resolve: makeResolver(notes.values()) };
const choose = (typed: string, from = 'Inbox/Here.md') => noteChoices(typed, from, vault, 0);

describe('what someone is writing', () => {
  it.each([
    ['See [[', { kind: 'note', from: 6, typed: '' }],
    ['See [[Acme f', { kind: 'note', from: 6, typed: 'Acme f' }],
    ['[[Acme]] and [[Go', { kind: 'note', from: 15, typed: 'Go' }],
    ['[[Acme#Wh', { kind: 'heading', from: 7, typed: 'Wh', target: 'Acme' }],
    ['- [ ] Call due:fri', { kind: 'day', from: 15, typed: 'fri' }],
    ['about #cus', { kind: 'tag', from: 7, typed: 'cus' }],
    ['/', { kind: 'insert', from: 0, typed: '' }],
    ['some words /ta', { kind: 'insert', from: 11, typed: 'ta' }],
  ])('%s', (before, wanted) => expect(wantedIn(before)).toEqual(wanted));

  it.each(['[[Acme]]', '[[Acme|the ba', '# ', '#', 'and/or', 'https://example.com/a', 'residue:', '1 / 2', 'a#b'])('nothing after %s', (before) => {
    expect(wantedIn(before)).toBeNull();
  });
});

describe('links to notes', () => {
  it('finds notes by a few letters, with area and folder', () => {
    expect(choose('acfo')[0]).toMatchObject({ label: 'Acme Foods', detail: 'Sales', text: 'Acme Foods' });
    expect(choose('goals').map(({ label }) => label)).toEqual(['Goals']);
  });

  it('writes the other name when that is what was typed', () => {
    expect(choose('bakery')[0]).toMatchObject({ label: 'Acme Foods', detail: 'The bakery · Sales', text: 'Acme Foods|The bakery' });
  });

  it('tells notes with the same name apart', () => {
    const texts = choose('pricing').map(({ detail, text }) => `${detail}: ${text}`);
    expect(texts).toContain('Strategy: Pricing');
    expect(texts).toContain('Sales/Deals: Sales/Deals/Pricing|Pricing');
  });

  it('offers to create a note last, but only when the name is free', () => {
    expect(choose('pric').at(-1)).toEqual({ label: 'Create "pric"', detail: 'Inbox', text: 'pric', create: { folder: 'Inbox', title: 'pric' } });
    expect(choose('Sales/New: one').at(-1)).toMatchObject({ label: 'Create "New one"', create: { folder: 'Sales', title: 'New one' } });
    expect(choose('pricing').some(({ create }) => create)).toBe(false);
  });

  it('shows the newest notes first when nothing is typed, without templates and without this note', () => {
    expect(choose('').map(({ label }) => label)).toEqual(['Goals', 'Pricing', 'Pricing', 'Acme Foods']);
  });

  it('knows the headings of a note', () => {
    expect(headingChoices('', notes.get('Sales/Acme Foods.md')).map(({ text }) => text)).toEqual(['What they need', 'Prices 2027']);
    expect(headingChoices('need', notes.get('Sales/Acme Foods.md'))).toHaveLength(1);
    expect(headingChoices('', undefined)).toEqual([]);
  });
});

it('completes tags, the most used first, without the half-written one', () => {
  expect(tagChoices('cust', notes.values())).toEqual([{ label: 'customer', detail: '2 notes', text: 'customer' }]);
  expect(tagChoices('i', notes.values()).map(({ label }) => label)).toEqual(['idea', 'idea/big']);
});

describe('days', () => {
  // A Friday.
  const today = '2026-12-25';
  const days = (typed: string): string[] => dayChoices(typed, today).map(({ label, text }) => `${label} ${text}`);
  it('offers the coming days', () => {
    expect(days('')).toEqual(['Today 2026-12-25', 'Tomorrow 2026-12-26', 'Sunday 2026-12-27', 'Monday 2026-12-28', 'Tuesday 2026-12-29', 'Wednesday 2026-12-30', 'Thursday 2026-12-31', 'Next week 2027-01-01']);
  });
  it('understands words', () => {
    expect(days('tom')).toEqual(['Tomorrow 2026-12-26']);
    expect(days('monday')).toEqual(['Monday 2026-12-28']);
    expect(days('friday')).toEqual(['Friday 2027-01-01']);
    expect(days('in 3 weeks')).toEqual(['Friday 2027-01-15']);
    expect(days('soon')).toEqual([]);
  });
});

it('fills in templates', () => {
  expect(fillTemplate('{{title}} on {{date}} at {{time}}', 'Call', new Date(2026, 0, 31, 9, 5), '2026-01-31')).toBe('Call on 2026-01-31 at 09:05');
});
