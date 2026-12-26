import { describe, expect, it } from 'vitest';
import { areaFacts, areaOfRun, dueNow, inboxFacts, nextUp, realNotes, sidesOf, thoughtTitle, weekFacts, whatHappened, type AreaFacts } from '../../shared/company.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { addDays, fromDay } from '../../shared/dates.ts';
import { buildGraph } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import type { NoteMeta, Run, Settings } from '../../shared/types.ts';

const TODAY = '2026-03-04';
const HOUR = 3_600_000;
const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } } as Settings;

/** Noon, so that no time zone moves it to another day. */
const daysAgo = (days: number, hour = 12): number => fromDay(addDays(TODAY, -days)).getTime() + hour * HOUR;

const note = (path: string, content = '', { created = 90, changed = 30 } = {}): NoteMeta =>
  parseNote({ path, content, created: daysAgo(created), modified: daysAgo(changed), rev: path, areas: DEFAULT_AREAS });

const factsOf = (id: string, notes: NoteMeta[]): AreaFacts => {
  const real = realNotes(notes, settings);
  return areaFacts(real, buildGraph(real), DEFAULT_AREAS, TODAY).find(({ area }) => area.id === id)!;
};

const run = (change: Partial<Run>): Run => ({
  id: 'r1', ask: null, skillId: 'cold-email', skillName: 'cold-email', notePath: null, instruction: '', mode: 'new', status: 'waiting', createdAt: daysAgo(1), startedAt: null, finishedAt: null,
  decidedAt: null, costUsd: null, error: null, steps: [], draft: null, savedPath: null, revises: null, ...change,
});

const texts = (tasks: { text: string }[]): string[] => tasks.map(({ text }) => text);

describe('areas', () => {
  it('counts notes, and those that changed in the last seven days', () => {
    const facts = factsOf('sales', [note('Sales/A.md', '', { changed: 0 }), note('Sales/Deep/B.md', '', { changed: 6 }), note('Sales/C.md', '', { changed: 7 }), note('Product/D.md')]);
    expect(facts.notes.map(({ title }) => title)).toEqual(['A', 'B', 'C']);
    expect(facts.changed).toBe(2);
  });

  it('takes the set-up steps from the note with the name of the area', () => {
    const facts = factsOf('sales', [note('Sales/Sales.md', '- [x] One done:2026-03-01\n- [ ] Two\n- [ ] Three'), note('Sales/Call.md', '- [ ] Ring Ana')]);
    expect(facts.home?.path).toBe('Sales/Sales.md');
    expect(facts.steps.map(({ text, done }) => [text, done])).toEqual([['One', true], ['Two', false], ['Three', false]]);
    expect(texts(facts.tasks)).toEqual(['Ring Ana']);
  });

  it('finds the home note by the new name first, then by the folder', () => {
    const renamed = [{ ...DEFAULT_AREAS[4]!, name: 'Customers' }];
    const [old, fresh] = [note('Sales/sales.md'), note('Sales/Customers.md')];
    const graph = buildGraph([]);
    expect(areaFacts([old], graph, renamed, TODAY)[0]!.home).toBe(old);
    expect(areaFacts([old, fresh], graph, renamed, TODAY)[0]!.home).toBe(fresh);
  });

  it('sorts tasks by urgency and collects the late ones', () => {
    const facts = factsOf('sales', [
      note('Sales/Sales.md', '- [ ] Late step due:2026-03-01'),
      note('Sales/A.md', '- [ ] Someday\n- [ ] Next month due:2026-04-01\n- [ ] Next week due:2026-03-11\n- [ ] Important priority:high\n- [ ] Today due:2026-03-04\n- [ ] Yesterday due:2026-03-03\n- [x] Finished due:2026-01-01'),
    ]);
    expect(texts(facts.tasks)).toEqual(['Yesterday', 'Today', 'Next week', 'Important', 'Next month', 'Someday']);
    expect(texts(facts.late)).toEqual(['Late step', 'Yesterday']);
    expect(texts(nextUp(facts, 9))).toEqual(['Late step', 'Yesterday', 'Today', 'Next week', 'Important', 'Next month', 'Someday']);
  });

  it('puts set-up steps before tasks that can wait', () => {
    const facts = factsOf('sales', [note('Sales/Sales.md', '- [x] One\n- [ ] Two\n- [ ] Three'), note('Sales/A.md', '- [ ] Soon due:2026-03-09')]);
    expect(texts(nextUp(facts))).toEqual(['Two', 'Three', 'Soon']);
  });

  it('names the most connected notes, but not the home note', () => {
    const facts = factsOf('sales', [note('Sales/Sales.md', '[[A]] [[B]] [[C]]'), note('Sales/A.md', '[[B]] [[C]]'), note('Sales/B.md'), note('Sales/C.md'), note('Sales/D.md')]);
    expect(facts.hubs.map(({ note: { title }, links }) => [title, links])).toEqual([['A', 3], ['B', 2], ['C', 2]]);
  });

  it('gives every area empty facts in an empty workspace', () => {
    const facts = areaFacts([], buildGraph([]), DEFAULT_AREAS, TODAY);
    expect(facts).toHaveLength(8);
    expect(facts[0]).toMatchObject({ home: null, notes: [], changed: 0, steps: [], tasks: [], late: [], hubs: [] });
  });

  it('stands each area on the side of its lobe, from front to back', () => {
    const all = areaFacts([], buildGraph([]), DEFAULT_AREAS, TODAY);
    const names = (list: AreaFacts[]): string[] => list.map(({ area }) => area.name);
    expect(names(sidesOf(all).left)).toEqual(['Strategy', 'Operations', 'Marketing', 'Knowledge']);
    expect(names(sidesOf(all).right)).toEqual(['Product', 'Engineering', 'Sales', 'People']);
    expect(names(sidesOf(all.slice(0, 1)).right)).toEqual([]);
  });

  it('gives a draft to the area it would be saved in, or to that of its note', () => {
    const draft = { title: 'Email', summary: '', content: '', path: 'Sales/Email.md', before: null, baseRev: null };
    expect(areaOfRun(run({ draft, notePath: 'Product/A.md' }), DEFAULT_AREAS)).toBe('sales');
    expect(areaOfRun(run({ draft: { ...draft, path: 'Inbox/Email.md' }, notePath: 'Product/A.md' }), DEFAULT_AREAS)).toBe('product');
    expect(areaOfRun(run({}), DEFAULT_AREAS)).toBeNull();
  });
});

describe('what needs the founder', () => {
  it('finds late tasks and those for today everywhere except in templates', () => {
    const notes = realNotes([note('Daily/2026-03-04.md', '- [ ] Today due:2026-03-04'), note('Sales/A.md', '- [ ] Late due:2026-03-02\n- [ ] Later due:2026-03-05'), note('Templates/T.md', '- [ ] Example due:2026-01-01')], settings);
    const due = dueNow(notes, TODAY);
    expect(texts(due.late)).toEqual(['Late']);
    expect(texts(due.today)).toEqual(['Today']);
  });

  it('says what waits in the inbox, the latest first', () => {
    const inbox = inboxFacts([note('Inbox/Old.md', '', { created: 12 }), note('Inbox/New.md', '', { created: 1 }), note('Sales/A.md')], settings);
    expect(inbox).toMatchObject({ count: 2, oldest: daysAgo(12) });
    expect(inbox.latest.map(({ title }) => title)).toEqual(['New', 'Old']);
    expect(inboxFacts([], settings)).toEqual({ count: 0, oldest: null, latest: [] });
  });
});

describe('the week', () => {
  const notes = [
    note('Sales/New.md', '[[Old]] and [[Old]] and [[Missing]]\n- [x] Call done:2026-03-03', { created: 2, changed: 1 }),
    note('Sales/Old.md', '- [x] Pay done:2026-02-24\n- [x] No day', { created: 40, changed: 0 }),
    note('Sales/Before.md', '', { created: 8, changed: 8 }),
  ];

  it('counts new notes with their links, changed notes and finished tasks', () => {
    expect(weekFacts(notes, buildGraph(notes), TODAY)).toMatchObject({ written: 1, links: 1, changed: 1, done: 1, before: { written: 1, done: 1 } });
  });

  it('spreads the same numbers over seven days that end today', () => {
    const { days, written, changed, done } = weekFacts(notes, buildGraph(notes), TODAY);
    expect(days.map(({ day }) => day)).toEqual(['2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04']);
    expect(days.slice(5)).toEqual([{ day: '2026-03-03', notes: 1, tasks: 1 }, { day: '2026-03-04', notes: 1, tasks: 0 }]);
    expect(days.reduce((sum, day) => sum + day.notes + day.tasks, 0)).toBe(written + changed + done);
  });

  it('does not compare when the notes are too young for it', () => {
    const young = notes.slice(0, 1);
    expect(weekFacts(young, buildGraph(young), TODAY).before).toBeNull();
  });
});

describe('what happened', () => {
  it('lists notes, finished tasks and skill runs by day, newest first', () => {
    const pricing = note('Strategy/Pricing.md', '- [x] Ask Ana done:2026-03-03', { created: 40, changed: 0 });
    const log = whatHappened([pricing, note('Sales/New.md', '', { created: 1, changed: 1 })], [run({ finishedAt: daysAgo(1, 15) })], TODAY);
    expect(log.map(({ day }) => day)).toEqual(['2026-03-04', '2026-03-03', '2026-01-23']);
    expect(log[0]!.events).toMatchObject([{ kind: 'changed', note: { title: 'Pricing' } }]);
    expect(log[1]!.events).toMatchObject([{ kind: 'done', at: null, task: { text: 'Ask Ana' } }, { kind: 'run', at: daysAgo(1, 15) }, { kind: 'new', note: { title: 'New' } }]);
  });

  it('shows notes that came together as one event', () => {
    const copied = ['A', 'B', 'C', 'D', 'E'].map((title) => note(`Sales/${title}.md`, '', { created: 0, changed: 0 }));
    expect(whatHappened(copied, [], TODAY)[0]!.events).toMatchObject([{ kind: 'many', what: 'new', notes: { length: 5 } }]);
    expect(whatHappened(copied.slice(0, 3), [], TODAY)[0]!.events).toHaveLength(3);
  });

  it('stops at the limit', () => {
    const notes = Array.from({ length: 30 }, (_, i) => note(`Sales/${i}.md`, '', { created: i, changed: i }));
    expect(whatHappened(notes, [], TODAY, 10).flatMap(({ events }) => events)).toHaveLength(10);
  });
});

describe('a quick thought', () => {
  it('gets a short title that works as a file name', () => {
    expect(thoughtTitle('Raise the price? Ask Sam: 20%')).toBe('Raise the price Ask Sam 20%');
    expect(thoughtTitle('?')).toBe('Thought');
    const long = thoughtTitle('What if we let every customer choose the day of the visit themselves, and only ring the ones who do not');
    expect(long).toBe('What if we let every customer choose the day of the visit');
  });
});
