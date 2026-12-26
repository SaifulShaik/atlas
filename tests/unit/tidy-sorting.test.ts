import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS, PERSONAL_AREAS } from '../../shared/areas.ts';
import { buildGraph } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { countLoose, looseEnds, makeAgenda, makeNames, makeTidyIndex } from '../../shared/tidy.ts';
import type { Settings } from '../../shared/types.ts';
import { sampleVault } from '../helpers/sample.ts';

const settings = { areas: DEFAULT_AREAS, folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } } as Settings;
const parse = (files: Record<string, string>) => Object.entries(files).map(([path, content]) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS }));
const indexOf = (files: Record<string, string>) => {
  const notes = parse(files);
  return makeTidyIndex(notes, buildGraph(notes), settings);
};
const thought = (text: string) => ({ title: text.split('\n')[0]!, text });

describe('suggesting an area', () => {
  it.each([
    ['send the invoice to the accountant', 'operations'],
    ['login crashes, api timeout', 'engineering'],
    ['newsletter for the launch', 'marketing'],
    ['customer wants a discount', 'sales'],
    ['interview questions for the new hire', 'people'],
    ['raise prices next quarter?', 'strategy'],
  ])('knows the usual words in an empty workspace: %s', (text, area) => {
    expect(indexOf({}).places(thought(text))[0]).toMatchObject({ area, folder: DEFAULT_AREAS.find(({ id }) => id === area)!.folder });
  });

  it.each([
    ['ring the dentist about the appointment', 'health'],
    ['the kitchen tap drips, find a plumber', 'home'],
    ['birthday present for my sister', 'family'],
    ['cancel the insurance, the bill went up', 'money'],
    ['book a flight and a hotel', 'travel'],
    ['practise spanish grammar', 'learning'],
  ])('knows the usual words of a private life: %s', (text, area) => {
    const index = makeTidyIndex([], buildGraph([]), { ...settings, areas: PERSONAL_AREAS });
    expect(index.places(thought(text))[0]?.area).toBe(area);
  });

  it('also works with a few areas', () => {
    const few = DEFAULT_AREAS.filter(({ id }) => ['product', 'sales', 'operations'].includes(id));
    const index = makeTidyIndex([], buildGraph([]), { ...settings, areas: few });
    expect(index.places(thought('customer wants a discount'))[0]?.area).toBe('sales');
    expect(index.places(thought('the blue door'))).toEqual([]);
  });

  it('says nothing when it is not sure', () => {
    for (const text of ['buy milk', 'the blue door', 'thoughts from the shower', '']) expect(indexOf({}).places(thought(text)), text).toEqual([]);
  });

  it('gives a reason people can check', () => {
    const index = indexOf({ 'Sales/Acme Foods.md': 'Lead.', 'People/Ana.md': '' });
    expect(index.places(thought('Talk\n[[Acme Foods]] wants a demo'))[0]).toMatchObject({ area: 'sales', reason: 'Links to Acme Foods' });
    expect(index.places(thought('invoice for the lawyer'))[0]?.reason).toBe('Mentions invoice and lawyer');
  });

  it('learns from notes that are sorted, down to the folder', () => {
    const files = Object.fromEntries(['Ashby', 'Brackwater', 'Coombe', 'Dunmarrow'].map((town) => [`Sales/Towns/${town}.md`, `The parish clerk of ${town} looks after the tower.`]));
    expect(indexOf(files).places(thought('parish clerk rang about the tower'))[0]).toEqual({ area: 'sales', folder: 'Sales/Towns', score: expect.any(Number), reason: 'Similar to 4 notes in Sales' });
  });

  it('finds notes about the same thing and names without a link', () => {
    const index = indexOf({ 'Sales/Harbor Hotels.md': 'Wants a yearly price for twelve hotels', 'Product/Search.md': 'Find notes', 'Strategy/Runway.md': 'Months of money' });
    expect(index.similar(thought('yearly price for hotels'))[0]?.path).toBe('Sales/Harbor Hotels.md');
    expect(index.mentioned('We met harbor hotels, and I search for the Runway')).toEqual(['Sales/Harbor Hotels.md', 'Strategy/Runway.md']);
  });

  it('is quick with 2,000 notes', () => {
    const notes = parse(sampleVault(2000));
    const graph = buildGraph(notes);
    const start = performance.now();
    const index = makeTidyIndex(notes, graph, settings);
    for (let i = 0; i < 20; i++) index.places(thought('two customers asked about the invoice'));
    // Usually about 50 ms. The limit is wide, for slow computers.
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe('names', () => {
  const names = (...titles: string[]) => makeNames(titles.map((title) => ({ path: `${title}.md`, title, aliases: [] })));

  it('guesses which note a broken link means', () => {
    const known = names('Onboarding flow', 'Acme Foods', 'Price list', 'Jack 3');
    expect(['Onbording flow', 'acme', 'The price lists', 'Sales/Acme Food', 'Jack 4', 'Church fund'].map(known.guess)).toEqual(['Onboarding flow.md', 'Acme Foods.md', 'Price list.md', 'Acme Foods.md', null, null]);
  });

  it('pairs names that say the same', () => {
    expect(names('Tower visit checklist', 'Tower visits checklist').twins()).toHaveLength(1);
    expect(names('Onboarding', 'Onbording').twins()).toHaveLength(1);
    expect(names('Idea', 'Idea 2').twins()).toHaveLength(1);
  });

  it('keeps people, series and dates apart', () => {
    expect(names('Interview Tom', 'Interview Tim', 'Q1 plan', 'Q2 plan', 'Sprint', 'Sprint 2', 'Sprint 3', 'Call 2026-01-02', 'Call 2026-01-03').twins()).toEqual([]);
  });
});

describe('loose ends', () => {
  const find = (files: Record<string, string>, today = '2026-03-20') => {
    const notes = parse(files);
    return looseEnds(notes, buildGraph(notes), settings, today);
  };
  const keys = (files: Record<string, string>) => find(files).map(({ key }) => key);

  it('collects each kind once', () => {
    expect(
      keys({
        'Sales/Acme Foods.md': '[[Acme Food]] [[Plan]]\n- [ ] Old due:2026-03-01\n- [ ] Fine due:2026-03-13',
        'Sales/Plan.md': '[[Acme Foods]]',
        'Product/Alone.md': 'Nobody links here',
        'Product/Blank.md': ' \n',
        'Product/Code.md': '```\nlet a = 1\n```\n[[Plan]]',
        'Product/Broken.md': '---\na: b: c\n---\n[[Plan]]',
        'Loose.md': 'x',
        'Archive/A.md': 'x',
        'Archive/B.md': 'x',
      }),
    ).toEqual(['late:Sales/Acme Foods.md:Old', 'link:acme food', 'place:Loose.md', 'place:Archive', 'alone:Product/Alone.md', 'blank:Product/Blank.md', 'props:Product/Broken.md']);
  });

  it('does not ask for links in subscriptions and defects', () => {
    expect(keys({ 'Sales/A.md': '---\ntype: defect\n---\nWords', 'Sales/B.md': '---\ntype: Subscription\n---\nWords', 'Sales/C.md': '---\ntype: letter\n---\nWords' })).toEqual(['alone:Sales/C.md']);
  });

  it('gives a new note a week to find its links', () => {
    const note = parseNote({ path: 'Product/Alone.md', content: 'x', created: new Date(2026, 2, 14).getTime(), modified: 0, rev: '', areas: DEFAULT_AREAS });
    expect(looseEnds([note], buildGraph([note]), settings, '2026-03-20')).toEqual([]);
    const ends = looseEnds([note], buildGraph([note]), settings, '2026-03-21');
    expect(ends.map(({ kind }) => kind)).toEqual(['alone']);
    // Listed, but not counted: sorting the inbox must not make the number grow.
    expect(countLoose(ends)).toBe(0);
  });

  it('proposes a note for a broken link, once for all places', () => {
    expect(find({ 'Sales/Acme Foods.md': '[[Acme Food]]', 'Sales/B.md': '[[acme food]] [[Acme Foods]]' })).toEqual([
      { kind: 'link', key: 'link:acme food', target: 'Acme Food', fix: 'Sales/Acme Foods.md', from: [expect.objectContaining({ from: 'Sales/Acme Foods.md' }), expect.objectContaining({ from: 'Sales/B.md' })] },
    ]);
  });

  it('leaves templates, daily notes, the inbox and a start page in peace', () => {
    const start = '[[A]] [[B]] [[C]]';
    expect(keys({ 'Templates/Meeting.md': '[[Nobody]]\n- [ ] x due:2020-01-01', 'Templates/Empty.md': '', 'Daily/2026-03-01.md': '', 'Inbox/Thought.md': '[[Nowhere]]', 'Start here.md': start, 'Sales/A.md': 'x', 'Sales/B.md': 'x', 'Sales/C.md': 'x' })).toEqual([]);
  });
});

describe('the agenda', () => {
  it('groups open tasks by day, newest promises first', () => {
    const notes = parse({
      'Sales/A.md': '- [ ] old due:2026-03-01\n- [ ] yesterday due:2026-03-19\n- [ ] now due:2026-03-20\n- [ ] soon due:2026-03-26\n- [ ] far due:2026-03-27\n- [ ] some day\n- [x] did done:2026-03-20\n- [x] before done:2026-03-19',
      'Product/B.md': '- [ ] urgent due:2026-03-20 priority:high',
      'Templates/T.md': '- [ ] no due:2026-03-20',
    });
    const { groups, done } = makeAgenda(notes, '2026-03-20', (path) => path.startsWith('Templates/'));
    expect(Object.values(groups).map((tasks) => tasks.map(({ text }) => text))).toEqual([['yesterday', 'old'], ['urgent', 'now'], ['soon'], ['far'], ['some day']]);
    expect(done.map(({ text }) => text)).toEqual(['did']);
    expect(groups.today[0]).toMatchObject({ area: 'product', note: 'B' });
  });
});
