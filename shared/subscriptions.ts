import type { AreaId, NoteMeta, NotePath, Settings } from './types.ts';
import { readEvery, type Every } from './cycles.ts';
import { readAmount, readCurrency } from './money.ts';
import { countOf, dayOf, flagOf, isOfType, textOf } from './records.ts';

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
