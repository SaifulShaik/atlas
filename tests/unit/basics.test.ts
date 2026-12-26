import { describe, expect, it } from 'vitest';
import { areaNameProblem, areaOfPath, DEFAULT_AREAS, guessAreas, PERSONAL_AREAS, REGIONS } from '../../shared/areas.ts';
import { addDays, daysBetween, isDay, parseDay } from '../../shared/dates.ts';
import { freePath, safeTitle, titleProblem } from '../../shared/paths.ts';
import { parseTaskLine, setTaskDone, setTaskDue } from '../../shared/tasks.ts';

describe('titles', () => {
  it('makes safe file names', () => {
    expect(safeTitle('  Call: Ana / Bo?  ')).toBe('Call Ana Bo');
    expect(safeTitle('...')).toBe('Untitled');
    expect(safeTitle('CON')).toBe('CON note');
  });

  it('explains what is wrong', () => {
    expect(titleProblem('Fine name')).toBeNull();
    expect(titleProblem('a/b')).toContain('/');
    expect(titleProblem(' ')).toBeTruthy();
  });

  it('adds a number when the name is taken', () => {
    expect(freePath('Inbox', 'Idea', (p) => p === 'Inbox/Idea.md')).toBe('Inbox/Idea 2.md');
  });
});

describe('days', () => {
  it('checks real calendar days', () => {
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('2028-02-29')).toBe(true);
  });

  it('adds and counts days across months and clock changes', () => {
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
  });

  it('understands everyday words', () => {
    const friday = '2026-12-25';
    expect(parseDay('tomorrow', friday)).toBe('2026-12-26');
    expect(parseDay('fri', friday)).toBe('2027-01-01');
    expect(parseDay('monday', friday)).toBe('2026-12-28');
    expect(parseDay('in 2 weeks', friday)).toBe('2027-01-08');
    expect(parseDay('soon', friday)).toBeNull();
  });

  it.each([
    ['1 March 2027', '2027-03-01'],
    ['March 1st, 2027', '2027-03-01'],
    ['3 sept 2020', '2020-09-03'],
    ['Jan 5', '2027-01-05'],
    ['25 dec', '2026-12-25'],
    ['24 dec', '2027-12-24'],
    ['29 feb', '2028-02-29'],
    ['31 april 2027', null],
    ['march', null],
    ['1 march 2', null],
    ['1/3/2027', null],
  ])('reads the date "%s"', (text, day) => {
    expect(parseDay(text, '2026-12-25')).toBe(day);
  });
});

describe('tasks', () => {
  it('reads both date styles', () => {
    expect(parseTaskLine('- [ ] Ship it due:2026-03-01 priority:high')).toEqual({ done: false, text: 'Ship it', due: '2026-03-01', doneOn: null, high: true });
    expect(parseTaskLine('  * [x] Pay ⏫ 📅 2026-03-01 ✅ 2026-02-28')).toEqual({ done: true, text: 'Pay', due: '2026-03-01', doneOn: '2026-02-28', high: true });
    expect(parseTaskLine('- not a task')).toBeNull();
  });

  it('ticks, unticks and moves the due date without touching the rest', () => {
    const line = '  - [ ] Call [[Ana]] due:2026-03-01';
    const done = setTaskDone(line, true, '2026-02-20');
    expect(done).toBe('  - [x] Call [[Ana]] due:2026-03-01 done:2026-02-20');
    expect(setTaskDone(done, false, '2026-02-21')).toBe(line);
    expect(setTaskDue(line, '2026-04-01')).toBe('  - [ ] Call [[Ana]] due:2026-04-01');
    expect(setTaskDue(line, null)).toBe('  - [ ] Call [[Ana]]');
  });
});

describe('areas', () => {
  const folders = { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' };

  it.each([['business', DEFAULT_AREAS], ['personal', PERSONAL_AREAS]])('has one lobe and one colour for each area of a %s workspace', (_, areas) => {
    expect(areas.map((a) => a.region)).toEqual(REGIONS);
    expect(areas.map((a) => a.hue)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const area of areas) expect(areaNameProblem(area.name, areas.filter((other) => other !== area).map((other) => other.name), folders)).toBeNull();
  });

  it('finds the area from the top folder', () => {
    expect(areaOfPath('sales/2026/Acme.md', DEFAULT_AREAS)).toBe('sales');
    expect(areaOfPath('Loose.md', DEFAULT_AREAS)).toBeNull();
  });

  it('maps the folders of an existing vault, keeping known names in place', () => {
    const areas = guessAreas(new Map([['Marketing', 3], ['Büro & Co', 9], ['Inbox', 40]]), folders);
    expect(areas.map((a) => a.id)).toEqual(['marketing', 'buro-co']);
    expect(areas[0]!.region).toBe('temporal-left');
    expect(areas[1]!.region).not.toBe('temporal-left');
  });

  it('keeps the usual order, so neighbours never get similar colours', () => {
    const areas = guessAreas(new Map([['Sales', 9], ['Strategy', 1], ['Product', 5]]), folders);
    expect(areas.map((a) => a.id)).toEqual(['strategy', 'product', 'sales']);
  });

  it('falls back to the default areas for an empty vault', () => {
    expect(guessAreas(new Map(), folders)).toHaveLength(8);
    expect(guessAreas(new Map(), folders, PERSONAL_AREAS)).toEqual(PERSONAL_AREAS);
  });

  it('knows the usual names of a private life', () => {
    const areas = guessAreas(new Map([['Money', 9], ['Garden', 5], ['Health', 1]]), folders, PERSONAL_AREAS);
    expect(areas.map((a) => a.id)).toEqual(['health', 'money', 'garden']);
    expect(areas[1]!.region).toBe('parietal-left');
  });
});
