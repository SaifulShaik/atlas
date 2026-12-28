import { describe, expect, it } from 'vitest';
import { parseNote } from '../../shared/parse.ts';
import { EVERY_DAY, WORKDAYS } from '../../shared/repeats.ts';
import { addStep, changeStep, copyDay, isActive, moveStep, readRoutines, readStep, removeStep, startsIn, stepKey, stepNamed, stepProblem, stepsOn, writeStep, type Routine, type StepText } from '../../shared/routines.ts';

const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };
const read = (content: string, path = 'Daily/Routines/Mine.md'): Routine => readRoutines([parseNote({ path, content, created: 0, modified: 0, rev: '', areas: [] })], settings)[0]!;
const plain: StepText = { start: null, length: null, name: 'Run', amount: null, days: EVERY_DAY };

const TEXT = `---
type: routine
starts: 2026-03-09
---
Why I do this.

## Steps

- 06:00 Get up
- 06:10-06:40 Run outside (15 min) on weekdays
  - the short way when it rains
- 20:00 Read **[[Clocks]]** (50 pages)

## Rules

- No phone for the first hour

## To take

- 08:00 Oats (1 bowl)
`;

describe('one line of a routine', () => {
  it.each<[string, Partial<StepText>]>([
    ['06:00 Get up', { start: 360, name: 'Get up' }],
    ['6 am: Get up', { start: 360, name: 'Get up' }],
    ['06:10-06:40 Run outside (15 min) on weekdays', { start: 370, length: 30, name: 'Run outside', amount: '15 min', days: WORKDAYS }],
    ['06:10, 30 min, Run', { start: 370, length: 30, name: 'Run' }],
    ['06:10 | 1 h 30 min | Run | Mon, Wed', { start: 370, length: 90, name: 'Run', days: [1, 3] }],
    ['Run on Mon and Wed (5 km)', { name: 'Run', amount: '5 km', days: [1, 3] }],
    ['23:45-00:15 Write down the day', { start: 1425, length: 30, name: 'Write down the day' }],
    ['[x] 9 pm Phone away, daily', { start: 1260, name: 'Phone away' }],
    ['Walk in the sun', { name: 'Walk in the sun' }],
    ['1.50 litres of water', { name: '1.50 litres of water' }],
    ['25:00 Nonsense', { name: '25:00 Nonsense' }],
    ['06:10 30 press-ups', { start: 370, name: '30 press-ups' }],
  ])('reads "%s"', (line, step) => expect(readStep(line)).toEqual({ ...plain, ...step }));

  it('reads back what it writes', () => {
    for (const step of [plain, { ...plain, start: 1425, length: 30, amount: '50 pages', days: [0] }, { ...plain, start: 0, days: WORKDAYS }, { ...plain, name: 'Ring Ana on Mon' }]) {
      expect(readStep(writeStep(step))).toEqual(step);
      expect(stepProblem(step)).toBeNull();
    }
  });

  it('says what cannot be written', () => {
    expect(stepProblem({ ...plain, name: ' ' })).toContain('name');
    expect(stepProblem({ ...plain, days: [] })).toContain('day');
    expect(stepProblem({ ...plain, name: '06:00 Run' })).toContain('without a time');
  });
});

describe('a routine', () => {
  const routine = read(TEXT);

  it('has steps, rules and things to take', () => {
    expect(routine).toMatchObject({ title: 'Mine', starts: '2026-03-09', ends: null });
    expect(routine.steps.map(({ kind, name, line }) => [kind, name, line])).toEqual([['step', 'Get up', 9], ['step', 'Run outside', 10], ['step', 'Read Clocks', 12], ['rule', 'No phone for the first hour', 16], ['take', 'Oats', 20]]);
  });

  it('counts from its first day to its last', () => {
    expect([startsIn(routine, '2026-03-04'), startsIn(routine, '2026-03-09')]).toEqual([5, null]);
    expect(['2026-03-08', '2026-03-09', '2026-03-11'].map((day) => isActive({ ...routine, ends: '2026-03-10' }, day))).toEqual([false, true, false]);
    expect(stepsOn([routine], '2026-03-08')).toEqual([]);
    // A Saturday.
    expect(stepsOn([routine], '2026-03-14').map(({ name }) => name)).toEqual(['No phone for the first hour', 'Get up', 'Oats', 'Read Clocks']);
  });

  it('survives a note that is broken or empty', () => {
    expect(read('---\ntype: routine\nstarts: soon\n---\n')).toMatchObject({ starts: null, steps: [] });
    expect(read('---\ntype: Routine\n---\n```\n- 06:00 Example\n```\n- 07:00 Real\n').steps.map(({ name }) => name)).toEqual(['Real']);
  });

  it('finds a step by some of its words, and does not guess between two', () => {
    expect(stepNamed(routine.steps, 'run')?.name).toBe('Run outside');
    expect(stepNamed(routine.steps, 'phone')?.name).toBe('No phone for the first hour');
    expect(stepNamed(routine.steps, 'e')).toBeNull();
    expect(stepNamed(routine.steps, 'swim')).toBeNull();
  });

  it('tells two steps with the same name apart by their time', () => {
    const [a, b] = [{ ...plain, start: 480 }, { ...plain, start: 1200 }];
    expect([stepKey(a, [a, b]), stepKey(b, [a, b]), stepKey(a, [a])]).toEqual(['run@08:00', 'run@20:00', 'run']);
  });
});

describe('changing a routine', () => {
  const [up, run, book, rule] = read(TEXT).steps;

  it('changes one line and nothing else', () => {
    expect(changeStep(TEXT, run!, { ...run!, start: 420, length: null })).toBe(TEXT.replace('06:10-06:40 Run', '07:00 Run'));
  });

  it('finds the line again after others were added above', () => {
    const later = TEXT.replace('Why I do this.', 'Why I do this.\n\nA second line.');
    expect(removeStep(later, run!)).toBe(later.replace('- 06:10-06:40 Run outside (15 min) on weekdays\n  - the short way when it rains\n', ''));
    expect(() => removeStep(TEXT.replace('Run outside', 'Swim'), run!)).toThrow('changed somewhere else');
  });

  it('moves a step with what is written below it, but not to another heading', () => {
    const moved = moveStep(TEXT, run!, -1);
    expect(read(moved).steps.slice(0, 3).map(({ name }) => name)).toEqual(['Run outside', 'Get up', 'Read Clocks']);
    expect(moved).toContain('on weekdays\n  - the short way when it rains\n- 06:00 Get up');
    expect(moveStep(moved, read(moved).steps[0]!, 1)).toBe(TEXT);
    expect(moveStep(TEXT, up!, -1)).toBe(TEXT);
    expect(moveStep(TEXT, book!, 1)).toBe(TEXT);
    expect(moveStep(TEXT, rule!, -1)).toBe(TEXT);
  });

  it('adds under the right heading, and makes one when there is none', () => {
    expect(addStep(TEXT, { ...plain, start: 1200 }, 'take')).toBe(`${TEXT}- 20:00 Run\n`);
    expect(addStep(TEXT, plain, 'rule')).toBe(TEXT.replace('first hour\n', 'first hour\n- Run\n'));
    expect(addStep('---\ntype: routine\n---\n', plain, 'rule')).toBe('---\ntype: routine\n---\n\n## Rules\n\n- Run\n');
    expect(addStep('## Steps\n', plain)).toBe('## Steps\n\n- Run\n');
  });

  it('copies a day to others and keeps links', () => {
    const text = '- Read [[Clocks]] on Mon\n- Run on Mon, Tue\n- Swim on Sun\n- Eat\n';
    expect(copyDay(text, 1, [2, 3])).toBe('- Read [[Clocks]] on Mon, Tue, Wed\n- Run on Mon, Tue, Wed\n- Swim on Sun\n- Eat\n');
  });

  it('keeps the line endings of Windows', () => {
    const text = TEXT.replaceAll('\n', '\r\n');
    const step = read(text).steps[1]!;
    expect(changeStep(text, step, { ...step, start: 420, length: null })).toBe(TEXT.replace('06:10-06:40 Run', '07:00 Run').replaceAll('\n', '\r\n'));
  });
});
