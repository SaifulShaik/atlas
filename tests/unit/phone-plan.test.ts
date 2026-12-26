import { describe, expect, it } from 'vitest';
import { planReminders } from '../../server/phone/plan.ts';

const one = { key: 'a', title: 'Server: payment', date: '2026-03-20', from: '2026-03-17' };
const two = { ...one, key: 'b' };
const stamp = ({ title }: { title: string }): string => title;
const known = { a: one.title };

describe('what changes in the list of reminders', () => {
  it('adds what is new and leaves alone what is there', () => {
    expect(planReminders([one, two], [{ key: 'a', done: false }], known, stamp)).toEqual({ put: [two], remove: [], known: { a: one.title, b: two.title } });
  });

  it('changes what says something else now', () => {
    const renamed = { ...one, title: 'Mail: payment' };
    expect(planReminders([renamed], [{ key: 'a', done: false }], known, stamp)).toMatchObject({ put: [renamed], known: { a: 'Mail: payment' } });
  });

  it('does not bring back what was ticked or deleted on the phone', () => {
    const renamed = { ...one, title: 'Mail: payment' };
    for (const wanted of [one, renamed]) {
      expect(planReminders([wanted], [{ key: 'a', done: true }], known, stamp).put).toEqual([]);
      expect(planReminders([wanted], [], known, stamp).put).toEqual([]);
    }
    // Also when Atlas has forgotten that it put it there.
    expect(planReminders([one], [{ key: 'a', done: true }], {}, stamp).put).toEqual([]);
  });

  it('takes away what is not wanted any more, but not what was ticked', () => {
    expect(planReminders([], [{ key: 'a', done: false }, { key: 'b', done: true }], known, stamp)).toEqual({ put: [], remove: ['a'], known: {} });
  });
});
