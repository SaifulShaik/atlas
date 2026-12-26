import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { areaFacts, realNotes } from '../../shared/company.ts';
import { addDays, fromDay } from '../../shared/dates.ts';
import { buildGraph } from '../../shared/links.ts';
import { whatAtlasNoticed } from '../../shared/noticed.ts';
import { parseNote } from '../../shared/parse.ts';
import { readSubscriptions } from '../../shared/subscriptions.ts';
import type { WorkspaceKind } from '../../shared/types.ts';

const today = '2026-03-04';
const areas = DEFAULT_AREAS.filter(({ id }) => ['sales', 'operations'].includes(id));
const settings = { ...DEFAULT_SETTINGS, areas };

/** What Atlas sees in these notes. Each one was written and changed so many days ago. */
function look(files: Record<string, [age: number, text: string]>, { left = [], kind = 'business' }: { left?: string[]; kind?: WorkspaceKind } = {}) {
  const parsed = Object.entries(files).map(([path, [age, content]]) => {
    const time = fromDay(addDays(today, -age)).getTime();
    return parseNote({ path, content, created: time, modified: time, rev: '', areas });
  });
  const notes = realNotes(parsed, settings);
  return whatAtlasNoticed({ facts: areaFacts(notes, buildGraph(notes), areas, today), notes, subs: readSubscriptions(notes, settings), today, kind, left: new Set(left) });
}

const calm = { 'Operations/A.md': [1, 'x'], 'Sales/B.md': [1, 'x'] } satisfies Record<string, [number, string]>;
const sub = (props: string): string => `---\ntype: subscription\n${props}\n---\n`;

it('says nothing about a workspace that is alive', () => {
  expect(look(calm)).toEqual([]);
  expect(look({})).toEqual([]);
});

it('notices tasks that are late for more than two weeks, in one entry for each area', () => {
  const files = { ...calm, 'Sales/B.md': [1, `- [ ] Call Ana due:${addDays(today, -15)}\n- [ ] Write due:${addDays(today, -20)}\n- [ ] Pay due:${addDays(today, -14)}\n`] } satisfies Record<string, [number, string]>;
  const [first, ...others] = look(files);
  expect(others).toEqual([]);
  expect(first).toMatchObject({ kind: 'late', area: 'sales', why: '2 tasks have been late for more than two weeks.' });
  // What was dismissed does not count any more, and the rest still does.
  expect(look(files, { left: [first!.things[0]!.key] })[0]!.things).toEqual([first!.things[1]]);
  expect(look(files, { left: first!.things.map(({ key }) => key) })).toEqual([]);
});

it('notices an area where nothing happened for a month, but not a holiday', () => {
  expect(look({ ...calm, 'Sales/B.md': [30, 'x'] }).map(({ id }) => id)).toEqual(['quiet:sales']);
  expect(look({ ...calm, 'Sales/B.md': [29, 'x'] })).toEqual([]);
  expect(look({ 'Operations/A.md': [40, 'x'], 'Sales/B.md': [50, 'x'] })).toEqual([]);
  // An empty area counts once the others are a month old.
  expect(look({ 'Operations/A.md': [1, 'x'] })).toEqual([]);
  expect(look({ 'Operations/A.md': [1, 'x'], 'Operations/B.md': [31, 'x'] }).map(({ why }) => why)).toEqual(['It has no notes at all.']);
});

it('notices a plan that stands still, with the next step', () => {
  const [found] = look({ ...calm, 'Sales/Sales.md': [35, '- [x] One\n- [ ] Two\n'] });
  expect(found).toMatchObject({ kind: 'steps', nextStep: 'Two', why: '1 of 2 steps done, and nothing changed there for 35 days.' });
  // Only one entry when the whole area is quiet.
  expect(look({ ...calm, 'Sales/B.md': [35, 'x'], 'Sales/Sales.md': [35, '- [ ] Two\n'] }).map(({ kind }) => kind)).toEqual(['quiet']);
});

it('notices subscriptions without an owner or with a day long gone', () => {
  const files = { ...calm, 'Operations/C.md': [1, sub(`every: month\nnext: ${addDays(today, -32)}`)], 'Operations/D.md': [1, sub(`owner: Ana\nevery: month\nnext: ${addDays(today, -20)}`)], 'Operations/E.md': [1, sub('status: cancelled')] } satisfies Record<string, [number, string]>;
  expect(look(files).map(({ kind, title }) => [kind, title])).toEqual([
    ['passed', 'Nobody checked "C"'],
    ['owner', 'Nobody owns "C"'],
  ]);
  expect(look(files, { kind: 'personal' }).map(({ kind }) => kind)).toEqual(['passed']);
  const trial = { ...calm, 'Operations/C.md': [1, sub(`owner: Ana\nstatus: trial\nevery: month\nnext: ${addDays(today, -1)}`)] } satisfies Record<string, [number, string]>;
  expect(look(trial).map(({ kind }) => kind)).toEqual(['passed']);
});
