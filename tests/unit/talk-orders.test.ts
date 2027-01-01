import { describe, expect, it } from 'vitest';
import { understand, type Known } from '../../shared/talk/fast.ts';
import { dueFor, nextDue, readOrder, readOrders, sayWhen, type Order } from '../../shared/talk/orders.ts';

const order = (more: Partial<Order> = {}): Order => ({ id: 'a', at: 480, days: [1, 2, 3, 4, 5], say: 'check my school email for anything new', aloud: false, since: 0, ran: null, last: null, ...more });
const known: Known = { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null, orders: [order(), order({ id: 'b', say: 'tell me the news' })] };

describe('jobs that come again', () => {
  it.each([
    ['Every weekday at 8, check my school email for anything new', 'every weekday at 8 am', 'check my school email for anything new', false],
    ['Hey Atlas, every morning tell me the weather please', 'every day at 8 am', 'tell me the weather', true],
    ['at 7:30 every day, read me the news', 'every day at 7:30 am', 'read me the news', true],
    ['check my school email every weekday at 8 am', 'every weekday at 8 am', 'check my school email', false],
    ['tell me the news every evening', 'every day at 6 pm', 'tell me the news', true],
    ['On Mondays and Thursdays at 6 pm look at my downloads folder', 'every Monday and Thursday at 6 pm', 'look at my downloads folder', false],
    ['research new bikes every sunday at 10', 'every Sunday at 10 am', 'research new bikes', false],
    ['every day at eight thirty check my mail and tell me what matters', 'every day at 8:30 am', 'check my mail and tell me what matters', true],
    // Two things at once stay together.
    ['every morning at 9 open my calendar and open Safari', 'every day at 9 am', 'open my calendar and open Safari', false],
    ['every weekend at noon brief me', 'every weekend day at noon', 'brief me', true],
  ])('%s', (said, when, say, aloud) => {
    const [command] = understand(said, known) ?? [];
    expect(command).toMatchObject({ do: 'order', order: { say, aloud } });
    expect(sayWhen((command as unknown as { order: Order }).order)).toBe(when);
  });

  it.each(['every morning at 7 I take creatine', 'every friday at 3 team meeting', 'every night at 11 remind me to sleep', 'On Monday at 9 check the course page', 'what do I have on Mondays', 'show me what I do every Monday', 'every day at 25 check my mail', 'every day at 8 read'])('not: %s', (said) => expect(readOrder(said, known.orders!)?.do).not.toBe('order'));

  it('are listed and stopped by their words', () => {
    expect(understand('What do you do on your own?', known)).toEqual([{ do: 'orders' }]);
    expect(understand('Stop checking my school email every weekday', known)).toEqual([{ do: 'noOrder', ids: ['a'] }]);
    expect(understand("don't read me the news anymore", known)).toEqual([{ do: 'noOrder', ids: ['b'] }]);
    expect(understand('cancel all scheduled jobs', known)).toEqual([{ do: 'noOrder', ids: ['a', 'b'] }]);
    expect(readOrder('stop the music every day', known.orders!)).toBeNull();
    expect(understand('stop', known)).toEqual([{ do: 'stop' }]);
  });
});

describe('when they are due', () => {
  const at = (text: string): number => new Date(text).getTime();

  it('is once, also a little late, and never for a time before they were made', () => {
    const one = order({ since: at('2026-12-28T07:00') }); // a Monday
    expect(dueFor(one, at('2026-12-28T07:59'))).toBeNull();
    const due = dueFor(one, at('2026-12-28T08:00'))!;
    expect(due).toBe(at('2026-12-28T08:00'));
    expect(dueFor({ ...one, ran: due }, at('2026-12-28T08:01'))).toBeNull();
    expect(dueFor(one, at('2026-12-28T11:30'))).toBe(due);
    expect(dueFor(one, at('2026-12-28T12:30'))).toBeNull();
    expect(dueFor({ ...one, since: at('2026-12-28T09:00') }, at('2026-12-28T09:01'))).toBeNull();
    expect(dueFor(one, at('2027-01-02T08:30'))).toBeNull(); // a Saturday
    // Over midnight.
    expect(dueFor(order({ at: 23 * 60 + 30 }), at('2026-12-29T00:10'))).toBe(at('2026-12-28T23:30'));
  });

  it('is the first of all of them', () => {
    expect(nextDue([order(), order({ at: 600, days: [0] })], at('2027-01-01T09:00'))).toBe(at('2027-01-03T10:00'));
    expect(nextDue([order({ days: [1] })], at('2026-12-28T08:00'))).toBe(at('2027-01-04T08:00'));
    expect(nextDue([], 0)).toBeNull();
  });

  it('takes only what makes sense from a file', () => {
    const good = order();
    expect(readOrders([good, good, { ...good, id: 'x y' }, { ...good, id: 'c', at: 2000 }, { ...good, id: 'd', days: [] }, { ...good, id: 'e', say: ' ' }, null, 7])).toEqual([good]);
    expect(readOrders(Array.from({ length: 50 }, (_, i) => ({ ...good, id: `n${i}` })))).toHaveLength(8);
    expect(readOrders('x')).toEqual([]);
  });
});
