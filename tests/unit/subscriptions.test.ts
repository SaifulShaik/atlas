import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { DEFAULT_AREAS, PERSONAL_AREAS } from '../../shared/areas.ts';
import { parseNote } from '../../shared/parse.ts';
import { changeProps } from '../../shared/records.ts';
import { lastCancelDay, nextPayment, paidChange, priceChange, priceText, readSubscriptions, subscriptionFolder, totalsOf, upcomingReminders, type Subscription } from '../../shared/subscriptions.ts';

const today = '2026-03-04';
const parse = (path: string, content: string) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS });
const note = (props: string): string => `---\ntype: subscription\n${props}\n---\nWords.\n`;
const read = (props: string, path = 'Operations/Subscriptions/Server.md'): Subscription => readSubscriptions([parse(path, note(props))], DEFAULT_SETTINGS)[0]!;

describe('reading', () => {
  it('knows every property, whoever wrote it', () => {
    expect(read('price: 12.50\ncurrency: eur\nevery: Monthly\nnext: 2026-03-10\nOwner: Ana\nnotice-days: 14\nstatus: Active\nlink: https://example.com/bill')).toMatchObject({
      title: 'Server',
      area: 'operations',
      status: 'active',
      price: 12.5,
      currency: 'EUR',
      every: 'month',
      next: '2026-03-10',
      owner: 'Ana',
      noticeDays: 14,
      link: 'https://example.com/bill',
    });
  });

  it('survives nonsense', () => {
    const sub = read('price: [cheap]\ncurrency: 7\nevery: now and then\nnext: soon\nstatus: {a: 1}\nnotice days: many\nlink: javascript:alert(1)\nowner:');
    expect(sub).toMatchObject({ status: 'active', price: null, currency: null, every: null, next: null, noticeDays: null, link: null, owner: null });
    expect(nextPayment(sub, today)).toBeNull();
    expect(paidChange(sub, today)).toBeNull();
    expect(priceText(sub)).toBeNull();
    expect(totalsOf([sub])).toEqual({ totals: [], left: [sub] });
    expect(upcomingReminders([sub], { today, days: 90, remindDays: 3 })).toEqual([]);
  });

  it('leaves out templates and other notes', () => {
    const notes = [parse('Templates/Subscription.md', note('price: 1')), parse('Sales/A.md', 'Words'), parse('Sales/B.md', '---\ntype: defect\n---\n')];
    expect(readSubscriptions(notes, DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe('the next payment', () => {
  it('rolls a passed day forward and keeps the 31st', () => {
    expect(nextPayment(read('every: month\nnext: 2026-01-31'), today)).toBe('2026-03-31');
    expect(nextPayment(read('every: month\nnext: 2026-01-31'), '2026-02-10')).toBe('2026-02-28');
    expect(nextPayment(read('every: year\nnext: 2024-02-29'), today)).toBe('2027-02-28');
    expect(nextPayment(read(`every: week\nnext: ${today}`), today)).toBe(today);
  });

  it('does not roll a trial, and ends with the subscription', () => {
    expect(nextPayment(read('every: month\nnext: 2026-03-01\nstatus: trial'), today)).toBe('2026-03-01');
    expect(nextPayment(read('every: month\nnext: 2026-03-10\nstatus: cancelled'), today)).toBeNull();
    expect(nextPayment(read('next: 2026-03-01'), today)).toBeNull();
  });

  it('knows the last day to cancel', () => {
    expect(lastCancelDay(read('every: year\nnext: 2026-05-02\nnotice days: 30'), today)).toBe('2026-04-02');
    expect(lastCancelDay(read('every: year\nnext: 2025-05-02\ncancel by: 2025-04-01'), today)).toBe('2026-04-01');
    expect(lastCancelDay(read('every: month\nnext: 2026-03-10\nnotice days: 14'), today)).toBeNull();
  });
});

describe('marking as paid', () => {
  /** Pays so many times, through the file each time. */
  const pay = (props: string, times: number): Subscription[] => {
    let content = note(props);
    return Array.from({ length: times }, () => {
      const [before] = readSubscriptions([parse('Operations/A.md', content)], DEFAULT_SETTINGS);
      content = changeProps(content, paidChange(before!, before!.next! > today ? before!.next! : today)!);
      return readSubscriptions([parse('Operations/A.md', content)], DEFAULT_SETTINGS)[0]!;
    });
  };

  it('moves by one payment and comes back to the 31st after February', () => {
    const paid = pay('price: 5\nevery: month\nnext: 2027-01-31', 4);
    expect(paid.map(({ next }) => next)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    expect(paid.map(({ payDay }) => payDay)).toEqual([31, null, 31, null]);
  });

  it('comes back to 29 February', () => {
    expect(pay('every: year\nnext: 2028-02-29', 4).map(({ next }) => next)).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });

  it('takes a day that passed long ago to the next one from today on', () => {
    expect(paidChange(read('every: month\nnext: 2025-12-10\ncancel by: 2025-12-01'), today)).toMatchObject({ next: '2026-03-10', 'cancel by': '2026-03-01', 'last paid': today });
  });

  it('turns a trial into a real one', () => {
    expect(paidChange(read(`every: month\nnext: ${today}\nstatus: trial`), today)).toMatchObject({ status: 'active', next: '2026-04-04' });
  });
});

it('keeps the old price when it changes, but not in another currency', () => {
  const sub = read('price: 10\ncurrency: EUR\nevery: month');
  expect(priceChange(sub, { price: 12 }, today)).toEqual({ price: 12, 'old price': 10, 'price since': today });
  for (const change of [{ price: 10 }, { price: 12, currency: 'USD' }, { owner: 'Ana' }]) expect(priceChange(sub, change, today)).toEqual(change);
});

describe('totals', () => {
  it('never adds different currencies together', () => {
    const subs = [read('price: 10\ncurrency: EUR\nevery: month'), read('price: 240 €\nevery: year'), read('price: 5\ncurrency: USD\nevery: week'), read('price: 30\ncurrency: USD\nevery: quarter')];
    expect(totalsOf(subs).totals).toEqual([
      { currency: 'USD', month: 31.67, year: 380 },
      { currency: 'EUR', month: 30, year: 360 },
    ]);
  });

  it('counts neither trials nor ended ones, and says what is left out', () => {
    const open = read('price: 10');
    const { totals, left } = totalsOf([open, read('price: 9\nevery: month\nstatus: trial'), read('price: 9\nevery: month\nstatus: canceled')]);
    expect(totals).toEqual([]);
    expect(left).toEqual([open]);
  });
});

describe('reminders', () => {
  it('lists what to say in the next days, each payment once', () => {
    const subs = [read('price: £116\nevery: month\nnext: 2026-01-31', 'Operations/Phone cards.md'), read('every: year\nnext: 2026-05-02\nnotice days: 30\nremind days: 10', 'Operations/Insurance.md')];
    const list = upcomingReminders(subs, { today, days: 90, remindDays: 3 });
    expect(list.map(({ title, date, remindOn, amount }) => [title, date, remindOn, amount])).toEqual([
      ['Phone cards: payment', '2026-03-31', '2026-03-28', '£116'],
      ['Insurance: last day to cancel', '2026-04-02', '2026-03-23', null],
      ['Phone cards: payment', '2026-04-30', '2026-04-27', '£116'],
      ['Insurance: payment', '2026-05-02', '2026-04-22', null],
      ['Phone cards: payment', '2026-05-31', '2026-05-28', '£116'],
    ]);
    expect(new Set(list.map(({ id }) => id)).size).toBe(5);
    // Tomorrow the same payments have the same ids.
    expect(upcomingReminders(subs, { today: '2026-03-05', days: 89, remindDays: 3 }).map(({ id }) => id)).toEqual(list.map(({ id }) => id));
  });

  it('keeps the 31st when the first one is in February', () => {
    const list = upcomingReminders([read('every: month\nnext: 2026-01-31')], { today: '2026-02-10', days: 80, remindDays: 0 });
    expect(list.map(({ date }) => date)).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('ends without a real day or number of days', () => {
    const sub = read('every: week\nnext: 2026-03-04');
    for (const wrong of [{ today: '' }, { days: Infinity }, { remindDays: NaN }]) expect(upcomingReminders([sub], { today, days: 9, remindDays: 3, ...wrong })).toEqual([]);
  });

  it('starts so many days before, and says when a trial ends', () => {
    const trial = read('price: 9\nevery: month\nnext: 2026-03-12\nstatus: trial');
    const days = (count: number): string[] => upcomingReminders([trial], { today, days: count, remindDays: 3 }).map(({ title }) => title);
    expect(days(4)).toEqual([]);
    expect(days(5)).toEqual(['Server: trial ends']);
  });
});

describe('the folder for new ones', () => {
  const folders = DEFAULT_SETTINGS.folders;
  it('is the area for money, also under another name', () => {
    expect(subscriptionFolder([], { areas: DEFAULT_AREAS, folders })).toBe('Operations/Subscriptions');
    expect(subscriptionFolder([], { areas: PERSONAL_AREAS, folders })).toBe('Money/Subscriptions');
    expect(subscriptionFolder([], { areas: DEFAULT_AREAS.map((area) => ({ ...area, folder: `My ${area.folder}`, name: `My ${area.name}` })), folders })).toBe('My Operations/Subscriptions');
    const own = { ...DEFAULT_AREAS[0]!, id: 'desk', name: 'Desk', folder: 'Desk', purpose: 'Bills and papers.' };
    expect(subscriptionFolder([], { areas: [DEFAULT_AREAS[0]!, own], folders })).toBe('Desk/Subscriptions');
  });

  it('is the inbox without such an area, and then where the others are', () => {
    const areas = DEFAULT_AREAS.filter(({ id }) => id !== 'operations').map((area) => ({ ...area, purpose: '' }));
    expect(subscriptionFolder([read('price: 1', 'Inbox/A.md')], { areas, folders })).toBe('Inbox');
    expect(subscriptionFolder([read('price: 1', 'Inbox/A.md'), read('price: 1', 'Sales/Tools/B.md')], { areas, folders })).toBe('Sales/Tools');
  });
});
