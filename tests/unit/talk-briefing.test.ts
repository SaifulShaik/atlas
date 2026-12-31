import { describe, expect, it } from 'vitest';
import type { Thing } from '../../shared/schedule.ts';
import { arc, briefing, saySkip, type DayFacts } from '../../shared/talk/briefing.ts';

const event = (title: string, start: number | null, end = start === null ? null : start + 60): Thing => ({ kind: 'event', title, start, end, key: title, day: '2026-03-04', path: 'a.md' }) as unknown as Thing;
const step = (title: string, start: number | null, done = false): Thing => ({ kind: 'step', title, start, end: null, done, key: title, day: '2026-03-04', path: 'a.md' }) as unknown as Thing;
const exercise = (name: string) => ({ name, sets: 4, reps: '8-12', rest: null, note: null });
const NOTHING: DayFacts = { minutes: 7 * 60, name: '', things: [], late: [], due: [], training: null, hasPlan: false, trained: 0, meals: [], paying: [] };
const FULL: DayFacts = {
  ...NOTHING,
  name: 'Ana',
  things: [event('Standup', 9 * 60), event('Dinner with June', 19 * 60), step('Water', 6 * 60, true), step('Read', 21 * 60)],
  late: ['Pay the rent'],
  due: ['Call the bank', 'Buy milk'],
  hasPlan: true,
  training: { day: 3, name: 'Lower body', exercises: [exercise('Squat'), exercise('Lunge')] },
  meals: [{ name: 'Lunch', time: '12:30', foods: [{ what: 'Rice', kcal: 700.4, protein: 41, carbs: 80, fat: 12 }] }],
  paying: [{ title: 'Music', when: 'tomorrow' }],
};
const texts = (facts: DayFacts): string[] => briefing(facts, '2026-03-04').map(({ text }) => text);

describe('the day, sentence by sentence', () => {
  it('says each part once, in order, and knows what each sentence is about', () => {
    const lines = briefing(FULL, '2026-03-04');
    expect(lines.map(({ part }) => part)).toEqual([null, 'events', 'training', 'food', 'routine', 'tasks', 'money', null]);
    expect(lines.slice(0, -1).map(({ text }) => text)).toEqual([
      'Good morning, Ana.',
      'Two events: Standup at 9 am and Dinner with June at 7 pm.',
      'Training is Lower body: 2 exercises, 8 sets.',
      'Food is planned: 700 calories and 41 grams of protein. Next is lunch at 12:30 pm.',
      'One step of your routine left. Next, Read at 9 pm.',
      'Two tasks due today, 1 late. The oldest is "Pay the rent".',
      'Music is paid tomorrow.',
    ]);
  });

  it('leaves out what is not there, and what is over', () => {
    expect(texts(NOTHING)).toEqual(['Good morning.', 'Nothing in your calendar.', 'That is all. Suspiciously quiet.']);
    expect(texts({ ...FULL, minutes: 21 * 60 })[1]).toBe('Everything in your calendar is behind you.');
    expect(texts({ ...NOTHING, things: [event('Trip', null), ...[8, 9, 10].map((hour) => event(`E${hour}`, hour * 60))] })[1]).toBe('Four events. First is Trip.');
  });

  it('ends in the same way all day', () => {
    expect(texts(FULL)).toEqual(texts(FULL));
  });

  it('answers whether the gym can be skipped, and forbids nothing', () => {
    expect(saySkip(FULL)).toBe('You can ask. It is Lower body today. You have not written down any training for a week. Just do Squat, and see.');
    expect(saySkip({ ...FULL, trained: 5 })).toContain('one day off is fine');
    expect(saySkip({ ...FULL, training: { day: 3, name: 'Rest', exercises: [] } })).toBe('No need. Today is a day of rest.');
    expect(saySkip(NOTHING)).toContain('nothing to skip');
  });

  it('draws a ring that begins at midnight, at the top', () => {
    expect(arc(0, 360, 80)).toBe('M 100.00 20.00 A 80 80 0 0 1 180.00 100.00');
    expect(arc(0, 1440, 80)).toContain(' 0 1 1 ');
    expect(arc(600, 600, 80)).not.toBe(arc(600, 600, 80).replace(/^M (\S+ \S+).*$/, 'M $1'));
  });
});
