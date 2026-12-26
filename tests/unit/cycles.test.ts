import { describe, expect, it } from 'vitest';
import { afterCycles, cyclesUntil, readEvery, type Every } from '../../shared/cycles.ts';

const steps = (day: string, every: Every, count: number): string[] => Array.from({ length: count }, (_, i) => afterCycles(day, every, i + 1));

describe('days that come back', () => {
  it('keeps to the end of the month after 31 January', () => {
    expect(steps('2026-01-31', 'month', 5)).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
    expect(afterCycles('2028-01-31', 'month', 1)).toBe('2028-02-29');
    expect(afterCycles('2026-11-30', 'quarter', 1)).toBe('2027-02-28');
  });

  it('knows leap years', () => {
    expect(steps('2028-02-29', 'year', 4)).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
    expect(afterCycles('2027-02-28', 'year', 1)).toBe('2028-02-28');
  });

  it('goes over the end of a year', () => {
    expect(afterCycles('2026-12-28', 'week', 1)).toBe('2027-01-04');
    expect(afterCycles('2026-12-31', 'month', 1)).toBe('2027-01-31');
  });

  it('remembers the 31st when the day was shortened, but not a day that does not fit', () => {
    expect(afterCycles('2026-02-28', 'month', 1, 31)).toBe('2026-03-31');
    expect(afterCycles('2026-02-28', 'month', 1)).toBe('2026-03-28');
    expect(afterCycles('2026-02-15', 'month', 1, 31)).toBe('2026-03-15');
    expect(afterCycles('2026-04-30', 'month', 1, 99)).toBe('2026-05-30');
  });

  it('counts how far a passed day has to roll', () => {
    expect(cyclesUntil('2026-01-31', 'month', '2026-03-31')).toBe(2);
    expect(cyclesUntil('2026-01-31', 'month', '2026-04-01')).toBe(3);
    expect(cyclesUntil('2026-03-04', 'month', '2026-03-04')).toBe(0);
    expect(cyclesUntil('2020-02-29', 'year', '2026-03-01')).toBe(7);
    expect(cyclesUntil('2026-01-01', 'week', '2026-01-09')).toBe(2);
    // The first day not before today, whatever the start.
    for (const every of ['week', 'month', 'quarter', 'year'] as const) {
      for (const start of ['2024-01-31', '2024-02-29', '2025-08-30', '2026-03-03']) {
        const count = cyclesUntil(start, every, '2026-03-04');
        expect(afterCycles(start, every, count) >= '2026-03-04', `${start} ${every}`).toBe(true);
        expect(afterCycles(start, every, count - 1) < '2026-03-04', `${start} ${every}`).toBe(true);
      }
    }
  });
});

it('reads how often in the words people use', () => {
  expect(['monthly', 'Every month', 'a month', 'per month', '/mo'].map(readEvery)).toEqual(Array(5).fill('month'));
  expect(['yearly', 'annual', '12 months', 'week', 'every 3 months'].map(readEvery)).toEqual(['year', 'year', 'year', 'week', 'quarter']);
  expect(['sometimes', '', '2 years'].map(readEvery)).toEqual([null, null, null]);
});
