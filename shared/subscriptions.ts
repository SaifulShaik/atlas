import type { AreaId, NoteMeta, NotePath, Settings } from './types.ts';
import { afterCycles, cyclesUntil, readEvery, wishFor, type Every } from './cycles.ts';
import { addDays, isDay } from './dates.ts';
import { money, readAmount, readCurrency } from './money.ts';
import { inFolder, join, topFolder } from './paths.ts';
import { countOf, dayOf, flagOf, isOfType, textOf, type Change } from './records.ts';

export type SubscriptionStatus = 'active' | 'trial' | 'cancelled';

/** Something that is paid again and again. One note each, with `type: subscription` at its top. */
export interface Subscription {
  path: NotePath;
  title: string;
  area: AreaId | null;
  status: SubscriptionStatus;
  price: number | null;
  /** Null when only a number is written. */
  currency: string | null;
  every: Every | null;
  /** The next payment as it stands in the note, which may have passed. For a trial it is the day it ends. */
  next: string | null;
  /** The real day of the month, when `next` had to be a shorter one, such as 28 February for the 31st. */
  payDay: number | null;
  owner: string | null;
  category: string | null;
  link: string | null;
  /** Last day to cancel: a fixed day, or so many days before the payment. */
  cancelBy: string | null;
  noticeDays: number | null;
  /** Days of warning before a payment. Null uses the setting. */
  remindDays: number | null;
  oldPrice: number | null;
  priceSince: string | null;
  lastPaid: string | null;
  /** Still paid, but nobody uses it. */
  unused: boolean;
}

const TYPE = 'subscription';

function statusOf(text: string | null): SubscriptionStatus {
  if (/^(?:free )?trial/i.test(text ?? '')) return 'trial';
  return /^(?:cancel|end|stop|over\b)/i.test(text ?? '') ? 'cancelled' : 'active';
}

const amountOf = (text: string | null) => (text === null ? null : readAmount(text));

function toSubscription({ path, title, area, props }: NoteMeta): Subscription {
  const price = amountOf(textOf(props, 'price', 'amount', 'cost'));
  return {
    path,
    title,
    area,
    status: statusOf(textOf(props, 'status')),
    price: price?.value ?? null,
    currency: readCurrency(textOf(props, 'currency') ?? '') ?? price?.currency ?? null,
    every: readEvery(textOf(props, 'every', 'billing') ?? ''),
    next: dayOf(props, 'next', 'next payment'),
    payDay: countOf(props, 'pay day'),
    owner: textOf(props, 'owner'),
    category: textOf(props, 'category'),
    link: webLink(textOf(props, 'link', 'url')),
    cancelBy: dayOf(props, 'cancel by'),
    noticeDays: countOf(props, 'notice days', 'notice'),
    remindDays: countOf(props, 'remind days', 'remind'),
    oldPrice: amountOf(textOf(props, 'old price'))?.value ?? null,
    priceSince: dayOf(props, 'price since'),
    lastPaid: dayOf(props, 'last paid'),
    unused: flagOf(props, 'unused'),
  };
}

/** Only addresses of web pages. Anything else, such as `javascript:`, is no link. */
export function webLink(text: string | null): string | null {
  if (!text || !/^https?:\/\//i.test(text)) return null;
  return URL.canParse(text) ? text : null;
}

/** Every subscription in the notes, wherever it lies, by name. */
export const readSubscriptions = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): Subscription[] =>
  [...notes]
    .filter((note) => isOfType(note, TYPE, settings))
    .map(toSubscription)
    .sort((a, b) => a.title.localeCompare(b.title));

/**
 * The next payment from today on. A day that has passed rolls forward here, and the note stays as it is.
 * The end of a trial never rolls.
 */
export function nextPayment({ status, next, every, payDay }: Subscription, today: string): string | null {
  if (status === 'cancelled' || next === null) return null;
  if (status === 'trial' || next >= today) return next;
  return every && afterCycles(next, every, cyclesUntil(next, every, today, payDay), payDay);
}

/** The last day to cancel before the next payment, or null when there is none or it has passed. */
export function lastCancelDay(sub: Subscription, today: string): string | null {
  const due = nextPayment(sub, today);
  if (due === null) return null;
  const { cancelBy, noticeDays, every, next, payDay } = sub;
  // A fixed day moves on together with the payment.
  const fixed = cancelBy && (every && sub.status === 'active' ? afterCycles(cancelBy, every, cyclesUntil(next!, every, today, payDay)) : cancelBy);
  const day = fixed ?? (noticeDays === null ? null : addDays(due, -noticeDays));
  return day !== null && day >= today ? day : null;
}

/** By the next payment, the soonest first. Those without a day come last. */
export const soonestFirst =
  (today: string) =>
  (a: Subscription, b: Subscription): number =>
    (nextPayment(a, today) ?? '~').localeCompare(nextPayment(b, today) ?? '~') || a.title.localeCompare(b.title);

const A_YEAR: Record<Every, number> = { week: 52, month: 12, quarter: 4, year: 1 };

export const yearly = ({ price, every }: Subscription): number | null => (price === null || every === null ? null : price * A_YEAR[every]);

export interface Total {
  currency: string | null;
  month: number;
  year: number;
}

/**
 * What the active ones cost. Different currencies are never added together. `left` are those without a price
 * or without how often, so nobody takes the sum for the whole truth.
 */
export function totalsOf(subs: Subscription[]): { totals: Total[]; left: Subscription[] } {
  const years = new Map<string | null, number>();
  const left: Subscription[] = [];
  for (const sub of subs.filter(({ status }) => status === 'active')) {
    const year = yearly(sub);
    if (year === null) left.push(sub);
    else years.set(sub.currency, (years.get(sub.currency) ?? 0) + year);
  }
  const cents = (value: number): number => Math.round(value * 100) / 100;
  const totals = Array.from(years, ([currency, year]) => ({ currency, month: cents(year / 12), year: cents(year) }));
  return { totals: totals.sort((a, b) => b.year - a.year), left };
}

/** "£116 a month", or what is known of it. */
export function priceText({ price, currency, every }: Subscription): string | null {
  return price === null ? null : `${money(price, currency)}${every ? ` a ${every}` : ''}`;
}

export interface Reminder {
  /** Stays the same for the same payment, so a phone can tell which ones it knows. */
  id: string;
  kind: 'payment' | 'trial' | 'cancel';
  path: NotePath;
  /** "Phone cards", as the note is called. */
  name: string;
  /** Says it all in one line: "Phone cards: last day to cancel". */
  title: string;
  date: string;
  /** The first day to say it. It can be before today when the date is close. */
  remindOn: string;
  /** "£116", or null when no price is known. */
  amount: string | null;
}

const SAYS: Record<Reminder['kind'], string> = { payment: 'payment', trial: 'trial ends', cancel: 'last day to cancel' };

/** Used while the settings say nothing else. */
export const REMIND_DAYS = 3;

/**
 * Everything to be reminded of between today and `days` later, the soonest first. A reminder belongs to the list
 * from its first day on: with 3 days of warning, a payment in 10 days is in the list for the next 7.
 */
export function upcomingReminders(subs: Subscription[], { today, days, remindDays }: { today: string; days: number; remindDays: number }): Reminder[] {
  // Without a real day the list would have no end.
  if (!isDay(today) || !Number.isFinite(days) || !Number.isFinite(remindDays)) return [];
  const end = addDays(today, days);
  const list: Reminder[] = [];
  for (const sub of subs) {
    const first = nextPayment(sub, today);
    if (first === null) continue;
    const { path, title, next, every, payDay, status, price, currency } = sub;
    const lead = sub.remindDays ?? remindDays;
    const add = (kind: Reminder['kind'], date: string): boolean => {
      const remindOn = addDays(date, -lead);
      if (date < today || remindOn > end) return false;
      list.push({ id: `${kind}:${path}:${date}`, kind, path, name: title, title: `${title}: ${SAYS[kind]}`, date, remindOn, amount: price === null ? null : money(price, currency) });
      return true;
    };
    const cancel = lastCancelDay(sub, today);
    if (cancel) add('cancel', cancel);
    if (status === 'trial') add('trial', first);
    else if (!every) add('payment', first);
    // Counted from the day in the note, because the first one may be a shortened day in February.
    else for (let step = cyclesUntil(next!, every, today, payDay); add('payment', afterCycles(next!, every, step, payDay)); step++);
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/** What to show today: everything whose first day of warning has come. */
export const dueSoon = (subs: Subscription[], today: string, remindDays: number): Reminder[] => upcomingReminders(subs, { today, days: 0, remindDays });

/**
 * What to write when somebody says it was paid: the day moves on by one payment. A day that has passed long ago
 * moves to the next one from today on. Null when the note does not say when or how often.
 */
export function paidChange({ next, every, payDay, cancelBy }: Subscription, today: string): Change | null {
  if (next === null || every === null) return null;
  const steps = Math.max(1, cyclesUntil(next, every, today, payDay));
  const wish = wishFor(next, payDay);
  const day = afterCycles(next, every, steps, payDay);
  const shortened = every !== 'week' && Number(day.slice(-2)) < wish;
  return {
    status: 'active',
    next: day,
    'pay day': shortened ? wish : null,
    'cancel by': cancelBy === null ? undefined : afterCycles(cancelBy, every, steps),
    'last paid': today,
  };
}

/** Keeps the old price when a new one is written, so that a rise can be seen. */
export const priceChange = (sub: Subscription, change: Change, today: string): Change =>
  typeof change.price === 'number' && sub.price !== null && change.price !== sub.price && (change.currency ?? sub.currency) === sub.currency ? { ...change, 'old price': sub.price, 'price since': today } : change;

/** Areas that look after money, in the order to try them. */
const MONEY = /\b(?:money|financ\w*|operations|bills?|accounts|admin\w*)\b/i;

/**
 * Where a new one goes: to the others, or else into the area for money. That is Operations or Money, whatever it
 * is called now, or one that says it is about money. Without any the inbox takes it, and once it is sorted the
 * next ones follow it.
 */
export function subscriptionFolder(subs: Subscription[], { areas, folders }: Pick<Settings, 'areas' | 'folders'>): string {
  const counts = new Map<string, number>();
  for (const { path } of subs) {
    const folder = path.slice(0, path.lastIndexOf('/'));
    if (topFolder(path) && !inFolder(path, folders.inbox)) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (most) return most[0];
  const area = areas.find(({ id }) => id === 'operations' || id === 'money') ?? areas.find(({ name }) => MONEY.test(name)) ?? areas.find(({ purpose }) => MONEY.test(purpose));
  return area ? join(area.folder, 'Subscriptions') : folders.inbox;
}
