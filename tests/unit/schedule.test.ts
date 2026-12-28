import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readEvents } from '../../shared/events.ts';
import { parseNote } from '../../shared/parse.ts';
import { readRoutines } from '../../shared/routines.ts';
import { clashesOf, meetingsOn, nextThing, partOn, sideBySide, stepNow, tasksByDay, whatIsOn, type CalendarWorld } from '../../shared/schedule.ts';
import { readSubscriptions } from '../../shared/subscriptions.ts';
import { ticksByDay } from '../../shared/ticks.ts';

const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };

function worldOf(files: Record<string, string>, today = '2026-03-04'): CalendarWorld {
  const notes = Object.entries(files).map(([path, content]) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: [] }));
  const routines = readRoutines(notes, settings);
  return { events: readEvents(notes, settings), routines, ticks: ticksByDay(notes, routines, settings), tasks: tasksByDay(notes, settings), subs: readSubscriptions(notes, settings), today };
}
const event = (props: string): string => `---\ntype: event\n${props}\n---\n`;
const routine = (lines: string, props = ''): string => `---\ntype: routine\n${props}---\n${lines}`;
const says = (world: CalendarWorld, day: string): string[] => whatIsOn(world, day).map(({ kind, title, start, end }) => [kind, title, start, end].filter((one) => one !== null).join(' '));

// Clocks change on 29 March and 25 October 2026 there.
const zone = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Berlin'));
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe('what is on', () => {
  it('has events, steps, tasks and payments of the day, what has no time first', () => {
    const world = worldOf({
      'A/Lunch.md': event('date: 2026-03-04\nstart: 12:00\nend: 13:00'),
      'A/Fair.md': event('date: 2026-03-04'),
      'Daily/Mine.md': routine('- 06:00 Get up\n- 07:00 Swim on Sun\n## Rules\n- No phone\n'),
      'Daily/2026-03-04.md': '## Routine\n- [x] 06:00 Get up\n',
      'Sales/Calls.md': '- [ ] Ring Ana due:2026-03-04\n- [x] Old due:2026-03-04\n',
      'Money/Server.md': '---\ntype: subscription\nnext: 2026-02-04\nevery: month\nremind days: 9\n---\n',
      'Templates/Event.md': event('date: 2026-03-04'),
    });
    expect(says(world, '2026-03-04')).toEqual(['event Fair', 'step No phone', 'task Ring Ana', 'payment Server', 'step Get up 360', 'event Lunch 720 780']);
    expect(whatIsOn(world, '2026-03-04').map((thing) => thing.kind === 'step' && thing.done)).toEqual([false, false, false, false, true, false]);
    // A payment rolls forward, so the past does not claim one.
    expect(says(world, '2026-02-04')).toEqual(['step No phone', 'step Get up 360']);
  });

  it('goes on after midnight and still belongs to the evening', () => {
    const world = worldOf({ 'A/Watch.md': event('date: 2026-02-28\nstart: 22:00\nend: 01:30'), 'Daily/Mine.md': routine('- 23:45-00:15 Write on Sat\n'), 'Daily/2026-02-28.md': '## Routine\n- [x] 23:45 Write\n' });
    const [watch, write] = whatIsOn(world, '2026-03-01');
    expect([watch, write]).toMatchObject([{ title: 'Watch', day: '2026-02-28' }, { title: 'Write', day: '2026-02-28', done: true }]);
    expect([partOn(watch!, '2026-02-28'), partOn(watch!, '2026-03-01'), partOn(write!, '2026-03-01')]).toEqual([{ from: 1320, to: 1440 }, { from: 0, to: 90 }, { from: 0, to: 15 }]);
    expect(whatIsOn(world, '2026-03-02')).toEqual([]);
  });

  it('knows the 29th of February and the end of a month', () => {
    const world = worldOf({ 'A/Rent.md': event('date: 2028-01-31\nrepeat: monthly'), 'A/Leap.md': event('date: 2028-02-29') });
    expect(says(world, '2028-02-29')).toEqual(['event Leap', 'event Rent']);
    expect(says(world, '2028-03-31')).toEqual(['event Rent']);
    expect(says(world, '2028-03-29')).toEqual([]);
  });

  it('lists the meetings', () => {
    const world = worldOf({ 'A/Board.md': event('date: 2026-03-04\nstart: 15:00\nmeeting: true'), 'A/Call.md': event('date: 2026-03-04\nstart: 09:00\nnotes: "[[Ana]]"'), 'A/Lunch.md': event('date: 2026-03-04') });
    expect(meetingsOn(world, '2026-03-04').map(({ title }) => title)).toEqual(['Call', 'Board']);
  });
});

describe('what comes next', () => {
  const world = worldOf({ 'Daily/Mine.md': routine('- 02:30 Look at the clocks\n- 06:00 Get up\n- 21:00 Read\n'), 'Daily/2026-03-28.md': '## Routine\n- [x] 21:00 Read\n', 'A/Call.md': event('date: 2026-10-25\nstart: 03:30') });
  const next = (now: string) => {
    const found = nextThing(world, new Date(now));
    return found && `${found.thing.title} ${found.at.toISOString()}`;
  };

  it('skips what is done, and what has begun', () => {
    expect(next('2026-03-04T06:00:00')).toBe('Read 2026-03-04T20:00:00.000Z');
    expect(next('2026-03-04T05:59:00')).toBe('Get up 2026-03-04T05:00:00.000Z');
  });

  it('is right in the night the clocks go forward, when 02:30 does not exist', () => {
    expect(next('2026-03-28T20:00:00')).toBe('Look at the clocks 2026-03-29T01:30:00.000Z');
    expect(next('2026-03-29T03:45:00')).toBe('Get up 2026-03-29T04:00:00.000Z');
  });

  it('is right in the night they go back', () => {
    expect(next('2026-10-25T02:45:00')).toBe('Call 2026-10-25T02:30:00.000Z');
    expect(next('2026-10-25T03:45:00')).toBe('Get up 2026-10-25T05:00:00.000Z');
  });

  it('says nothing when there is nothing', () => expect(nextThing(worldOf({}), new Date('2026-03-04T06:00:00'))).toBeNull());
});

describe('clashes', () => {
  const clashes = (lines: string, props: string, today = '2026-03-04') => {
    const { routines, events } = worldOf({ 'Daily/Mine.md': routine(lines), 'A/Call.md': event(props) });
    return clashesOf(routines[0]!, events, today).map(({ step, event: other, days }) => [step.name, other.title, ...days]);
  };

  it('names the step, the event and the days', () => {
    expect(clashes('- 08:45-09:15 Run\n- 09:30 Tea\n- 10:00 Mail\n', 'date: 2026-03-02\nstart: 09:00\nend: 10:00\nrepeat: weekly\nuntil: 2026-03-20')).toEqual([['Run', 'Call', '2026-03-09', '2026-03-16'], ['Tea', 'Call', '2026-03-09', '2026-03-16']]);
  });

  it('sees over midnight, in both directions', () => {
    expect(clashes('- 00:30 Sleep\n', 'date: 2026-03-04\nstart: 23:00\nend: 01:00')).toEqual([['Sleep', 'Call', '2026-03-05']]);
    expect(clashes('- 23:30-00:30 Sleep\n', 'date: 2026-03-06\nstart: 00:15')).toEqual([['Sleep', 'Call', '2026-03-05']]);
  });

  it('is quiet when one ends as the other begins, or has no time', () => {
    expect(clashes('- 08:00-09:00 Run\n- Read\n', 'date: 2026-03-05\nstart: 09:00\nend: 10:00')).toEqual([]);
    expect(clashes('- 08:00 Run\n', 'date: 2026-03-05')).toEqual([]);
  });
});

describe('side by side', () => {
  it('shares the width only while things overlap', () => {
    expect(sideBySide([{ from: 0, to: 60 }, { from: 30, to: 90 }, { from: 60, to: 80 }, { from: 90, to: 100 }])).toEqual([{ column: 0, of: 2 }, { column: 1, of: 2 }, { column: 0, of: 2 }, { column: 0, of: 1 }]);
    expect(sideBySide([])).toEqual([]);
  });
});

describe('the step to do now', () => {
  const at = (time: string): Date => new Date(`2026-03-04T${time}:00`);
  const now = (time: string, ticks = ''): string | undefined =>
    stepNow(worldOf({ 'Daily/Mine.md': routine('- 06:00 Get up\n- 06:20 Run (15 min)\n- 06:40 Cold shower\n- Read\n- 21:00 Write\n'), 'Daily/2026-03-04.md': `## Routine\n${ticks}` }), at(time))?.thing.title;

  it('is the last one that has begun, and the one before it once that is ticked', () => {
    expect(now('05:59')).toBeUndefined();
    expect(now('06:00')).toBe('Get up');
    expect(now('06:45')).toBe('Cold shower');
    expect(now('06:45', '- [x] 06:40 Cold shower\n')).toBe('Run');
  });

  it('is forgotten two hours after its end', () => {
    expect(now('08:39')).toBe('Cold shower');
    expect(now('08:41')).toBeUndefined();
    expect(now('22:00')).toBe('Write');
  });
});
