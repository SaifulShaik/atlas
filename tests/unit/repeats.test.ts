import { describe, expect, it } from 'vitest';
import { addDays } from '../../shared/dates.ts';
import { comesOn, daysText, EVERY_DAY, readDays, readRepeat, repeatText, shiftDays, WEEKEND, WORKDAYS, type Repeat } from '../../shared/repeats.ts';

const daysOf = (repeat: Repeat, first: string, from: string, count: number): string[] => Array.from({ length: count }, (_, i) => addDays(from, i)).filter((day) => comesOn(repeat, first, day));

describe('days of the week', () => {
  it.each([
    ['daily', EVERY_DAY],
    ['every day', EVERY_DAY],
    ['on weekdays', WORKDAYS],
    ['Monday to Friday', WORKDAYS],
    ['weekends', WEEKEND],
    ['Mon, Wed and Fri', [1, 3, 5]],
    ['Tues & Thurs', [2, 4]],
    ['Fri-Mon', [1, 5, 6, 0]],
    ['every Sunday', [0]],
  ])('reads "%s"', (text, days) => expect(readDays(text)).toEqual(days));

  it.each(['', 'now and then', 'Monday the 3rd', 'money', 'sunny'])('does not guess "%s"', (text) => expect(readDays(text)).toBeNull());

  it('reads back what it writes', () => {
    for (const repeat of [EVERY_DAY, WORKDAYS, WEEKEND, [1, 3], [0], 'week', 'month'] as Repeat[]) expect(readRepeat(repeatText(repeat))).toEqual(repeat);
    expect(daysText([5, 1])).toBe('Mon, Fri');
  });

  it('moves days round the week', () => expect([shiftDays([1, 3], 1), shiftDays([1], -2)]).toEqual([[2, 4], [6]]));
});

describe('things that come again', () => {
  it('never comes before its first day', () => expect(comesOn(EVERY_DAY, '2026-03-04', '2026-03-03')).toBe(false));

  it('keeps the weekday over the change to summer time', () => {
    expect(daysOf('week', '2026-03-22', '2026-03-22', 15)).toEqual(['2026-03-22', '2026-03-29', '2026-04-05']);
  });

  it('comes on the last day of a month that is too short', () => {
    expect(daysOf('month', '2026-01-31', '2026-01-01', 150)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'].filter((day) => day < addDays('2026-01-01', 150)));
    expect(daysOf('month', '2026-01-30', '2026-02-20', 40)).toEqual(['2026-02-28', '2026-03-30']);
  });

  it('knows the 29th of February', () => {
    expect(daysOf('month', '2028-01-31', '2028-02-01', 29)).toEqual(['2028-02-29']);
    expect(daysOf('month', '2028-02-29', '2029-02-01', 58)).toEqual(['2029-02-28', '2029-03-29']);
  });
});
