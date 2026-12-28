import { describe, expect, it } from 'vitest';
import { readStep } from '../../shared/routines.ts';
import { dueCheckIn, isNothing, readDone } from '../../shared/talk/checkin.ts';

const never = (): boolean => false;

describe('when to ask', () => {
  const times = { morning: '07:30', evening: '21:00' };
  it('asks at the chosen times, and says when to look again', () => {
    expect(dueCheckIn(times, 400, never)).toEqual({ due: null, next: 450 });
    expect(dueCheckIn(times, 450, never)).toEqual({ due: 'morning', next: 690 });
    expect(dueCheckIn(times, 700, never)).toEqual({ due: null, next: 1260 });
    expect(dueCheckIn(times, 1300, never)).toEqual({ due: 'evening', next: null });
  });
  it('asks once a day, and never without a time', () => {
    expect(dueCheckIn(times, 450, (kind) => kind === 'morning')).toEqual({ due: null, next: 1260 });
    expect(dueCheckIn({ morning: null, evening: null }, 1300, never)).toEqual({ due: null, next: null });
  });
});

describe('what was done', () => {
  const steps = ['Run outside', 'Cold shower', 'Read (50 pages)'].map(readStep);
  const done = (answer: string) => readDone(answer, steps)?.map(({ name }) => name) ?? null;
  it('understands all, none and all but', () => {
    for (const answer of ['Yes', 'Yeah, all of them.', 'everything', 'I did']) expect(done(answer), answer).toHaveLength(3);
    for (const answer of ['No', 'none of them', 'Not really.']) expect(done(answer), answer).toEqual([]);
    expect(done('all but the run')).toEqual(['Cold shower', 'Read']);
    expect(done('Yes, except the cold shower')).toEqual(['Run outside', 'Read']);
  });
  it('understands names', () => {
    expect(done('The run and the cold shower')).toEqual(['Run outside', 'Cold shower']);
    expect(done('I did the run, but I skipped the shower and read')).toEqual(['Run outside']);
    expect(done("I didn't run, but I did read")).toEqual(['Read']);
    expect(done('only the shower')).toEqual(['Cold shower']);
  });
  it('does not guess', () => {
    for (const answer of ['It was a strange day', 'yes but the thing', 'maybe']) expect(done(answer), answer).toBeNull();
  });
});

it('knows an answer that says nothing', () => {
  for (const text of ['No.', 'nothing much', 'Skip that one', 'no thanks']) expect(isNothing(text), text).toBe(true);
  for (const text of ['No sugar tomorrow', 'Nothing beats a run']) expect(isNothing(text), text).toBe(false);
});
