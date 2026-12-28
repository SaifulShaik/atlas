import { describe, expect, it } from 'vitest';
import { clock, lengthText, lengthTo, readLength, readTime } from '../../shared/times.ts';

describe('times of day', () => {
  it.each([
    ['06:10', 370],
    ['6:10', 370],
    ['6 am', 360],
    ['6 a.m.', 360],
    ['6.30 pm', 1110],
    ['12 am', 0],
    ['12:15 pm', 735],
    ['24:00', 0],
  ])('reads %s', (text, minutes) => expect(readTime(text)).toBe(minutes));

  it.each(['6', '1.50', '25:00', '24:30', '13 pm', '6:7', 'noon', ''])('does not take "%s" for a time', (text) => expect(readTime(text)).toBeNull());

  it('writes a time after midnight as the clock shows it', () => {
    expect([0, 370, 1440, 1455].map(clock)).toEqual(['00:00', '06:10', '00:00', '00:15']);
  });

  it('reads and writes lengths', () => {
    expect(['15 min', '1 h', '1h 30min', '2 hours', '90 minutes'].map(readLength)).toEqual([15, 60, 90, 120, 90]);
    expect(['50 pages', '', '15', '30 h'].map(readLength)).toEqual([null, null, null, null]);
    expect([15, 60, 90].map(lengthText)).toEqual(['15 min', '1 h', '1 h 30 min']);
  });

  it('counts over midnight', () => expect(lengthTo(1410, 15)).toBe(45));
});
