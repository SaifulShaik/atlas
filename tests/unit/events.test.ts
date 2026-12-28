import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { editAll, eventProps, isOn, leaveOut, moveAll, readEvents, withoutDay, type CalendarEvent } from '../../shared/events.ts';
import { parseNote } from '../../shared/parse.ts';
import { changeProps } from '../../shared/records.ts';
import type { Settings } from '../../shared/types.ts';

const settings: Pick<Settings, 'folders'> = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };
const note = (props: string, path = 'Daily/Events/Lunch.md') => parseNote({ path, content: `---\ntype: event\n${props}\n---\nWords.\n`, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS });
const read = (props: string, path?: string): CalendarEvent => readEvents([note(props, path)], settings)[0]!;

describe('events', () => {
  it('reads what people write', () => {
    expect(read('date: 2026-03-04\nstart: 10:00\nend: 11:30\nplace: Town hall\npeople: [Ana, "[[People/Tom|Tom]]"]\nmeeting: true\nrepeat: weekly\nuntil: 2026-06-01\nexcept: [2026-03-11]')).toEqual({
      path: 'Daily/Events/Lunch.md', title: 'Lunch', date: '2026-03-04', start: 600, length: 90, place: 'Town hall', people: ['Ana', 'Tom'], meeting: true, notes: null, repeat: 'week', until: '2026-06-01', except: ['2026-03-11'],
    });
  });

  it('goes on after midnight when the end is earlier than the start', () => expect(read('date: 2026-03-04\nstart: 23:30\nend: 0:15')).toMatchObject({ start: 1410, length: 45 }));

  it('survives nonsense', () => {
    expect(read('date: 4 March 2026\nstart: soon\nend: 11:00\npeople: 7\nrepeat: now and then\nuntil: never\nexcept: {a: b}')).toMatchObject({ date: '2026-03-04', start: null, length: null, people: [], repeat: null, until: null, except: [] });
    expect(readEvents([note('date: 2026-02-30')], settings)).toEqual([]);
    expect(withoutDay([note('date: 2026-02-30'), note('date: 2026-02-28')], settings)).toHaveLength(1);
    expect(readEvents([note('date: 2026-03-04', 'Templates/Event.md')], settings)).toEqual([]);
  });

  it('knows the note with what was said, with and without quotes', () => {
    expect(read('date: 2026-03-04\nnotes: "[[Board call|call]]"')).toMatchObject({ meeting: true, notes: 'Board call' });
    expect(read('date: 2026-03-04\nmeeting: [[Board call]]')).toMatchObject({ meeting: true, notes: 'Board call' });
    expect(read('date: 2026-03-04\nnotes: bring cake')).toMatchObject({ meeting: false, notes: null });
  });

  it('hides the day in a file name', () => expect(read('date: 2026-03-04', 'A/Lunch 2026-03-04 2.md').title).toBe('Lunch'));

  it('comes again until its end, but not on the days left out', () => {
    const event = read('date: 2026-03-04\nrepeat: weekdays\nuntil: 2026-03-10\nexcept: 2026-03-06');
    expect(['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-10', '2026-03-11'].filter((day) => isOn(event, day))).toEqual(['2026-03-04', '2026-03-05', '2026-03-10']);
  });
});

describe('changing events', () => {
  const event = read('date: 2026-03-04\nstart: 10:00\nend: 11:00\nrepeat: Mon, Wed\nuntil: 2026-05-01\nexcept: [2026-03-09]');

  it('moves every time, with its days, its end and what was left out', () => {
    const content = changeProps('---\ntype: event\nrepeat: Mon, Wed # club\n---\n', moveAll(event, '2026-03-11', { day: '2026-03-12', start: 1410, length: 60 }));
    expect(content).toBe('---\ntype: event\nrepeat: Tue, Thu # club\nstart: "23:30"\nend: "00:30"\ndate: 2026-03-05\nuntil: 2026-05-02\nexcept: [2026-03-10]\n---\n'.replaceAll('"', ''));
  });

  it('touches only the times when the day stays', () => expect(moveAll(event, '2026-03-11', { day: '2026-03-11', start: 615, length: null })).toEqual({ start: '10:15', end: null }));

  it('saves a form that was opened on a later day', () => {
    const plan = { ...event, date: '2026-03-11' };
    expect(editAll(event, '2026-03-11', { ...plan, place: 'Tower' })).toMatchObject({ date: '2026-03-04', repeat: 'Mon, Wed', until: '2026-05-01', place: 'Tower' });
    expect(editAll(event, '2026-03-11', { ...plan, date: '2026-03-12' })).toMatchObject({ date: '2026-03-05', repeat: 'Tue, Thu', until: '2026-05-02', except: ['2026-03-10'] });
    expect(editAll(event, '2026-03-11', { ...plan, date: '2026-03-12', repeat: 'week' })).toMatchObject({ date: '2026-03-05', repeat: 'weekly' });
    expect(editAll({ ...event, repeat: null }, '2026-03-04', { ...plan, repeat: null })).toMatchObject({ date: '2026-03-11', repeat: null });
  });

  it('leaves out one day, once', () => expect(leaveOut(event, '2026-03-04')).toEqual({ except: ['2026-03-04', '2026-03-09'] }));

  it('writes what it reads', () => {
    const plan = { date: '2026-03-04', start: 1410, length: 45, place: 'Tower', people: ['Ana'], meeting: true, repeat: 'month' as const, until: '2026-09-01' };
    const props = parseNote({ path: 'A.md', content: changeProps('x\n', { type: 'event', ...eventProps(plan) }), created: 0, modified: 0, rev: '', areas: [] });
    expect(readEvents([props], settings)[0]).toMatchObject(plan);
  });
});
