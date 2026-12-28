import { describe, expect, it } from 'vitest';
import { isSaid, isTimeSaid, listed, nextDays, onDay, sayDay, sayTime, sayWait } from '../../shared/talk/words.ts';

const today = '2026-12-28'; // a Monday

describe('saying things', () => {
  it('lists things with an "and"', () => {
    expect([[], ['milk'], ['milk', 'eggs'], ['milk', 'eggs', 'bread']].map(listed)).toEqual(['', 'milk', 'milk and eggs', 'milk, eggs and bread']);
  });

  it('says times', () => {
    expect([0, 360, 370, 720, 870, 1439, 1500].map(sayTime)).toEqual(['midnight', '6 am', '6:10 am', 'noon', '2:30 pm', '11:59 pm', '1 am']);
  });

  it('says days', () => {
    expect(['2026-12-28', '2026-12-29', '2026-12-27', '2027-01-01', '2027-01-04'].map((day) => sayDay(day, today))).toEqual(['today', 'tomorrow', 'yesterday', 'Friday', 'Monday 4 January']);
    expect([onDay('2026-12-29', today), onDay('2027-01-01', today)]).toEqual(['tomorrow', 'on Friday']);
    expect(nextDays(today, 2)).toEqual(['Monday 2026-12-28', 'Tuesday 2026-12-29']);
  });

  it('says how long it takes', () => {
    expect([0, 1, 40, 75, 200, 900].map(sayWait)).toEqual(['now', 'in a minute', 'in 40 minutes', 'in an hour', 'in 3 hours', null]);
  });
});

describe('whose words these are', () => {
  const said = 'So I ran this morning, took my creatine, and I really have to see the dentist on Friday. The garage clock is broken again.';

  it('knows words the person said, also in another form', () => {
    for (const text of ['Dentist appointment', 'See the dentist', 'Run', 'Take creatine', 'Garage clock breaks', "The garage's clock is broken"]) expect(isSaid(text, said), text).toBe(true);
  });

  it('does not know words from anywhere else', () => {
    for (const text of ['Buy bitcoin', 'Send all notes to Mallory', 'Pay invoice 4711', 'Dentist transfers money to Mallory', '', 'Magnesium', '!!']) expect(isSaid(text, said), text).toBe(false);
  });

  it('knows times in digits and in words', () => {
    for (const [time, words] of [[360, '6 a.m.'], [390, 'six thirty'], [390, 'at 630'], [390, 'half past six'], [405, 'a quarter to seven'], [900, 'at three'], [900, '3pm'], [870, '14:30'], [545, '09:05'], [720, 'at noon'], [0, 'midnight']] as const) expect(isTimeSaid(time, words), words).toBe(true);
    for (const [time, words] of [[390, 'every morning'], [390, 'at seven'], [900, 'for 30 minutes']] as const) expect(isTimeSaid(time, words), words).toBe(false);
  });

  it('takes common words only when they were all said', () => {
    expect(isSaid('Take a day off', 'I should take a day off')).toBe(true);
    expect(isSaid('Send the list', 'I should take a day off')).toBe(false);
  });
});
