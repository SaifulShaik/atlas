import { digits } from './talk/desk.ts';
import type { NoteMeta, NotePath, Settings } from './types.ts';
import { addDays, isDay } from './dates.ts';
import { money, readAmount } from './money.ts';
import { isOfType } from './records.ts';
import { listed, sayDay } from './talk/words.ts';
import { readDay } from './tidy/thoughts.ts';

/** Money that was spent once. One line each, in a note for every month with `type: expenses` at its top. */
export interface ExpenseText {
  day: string;
  what: string;
  amount: number;
  currency: string | null;
  category: Category;
}
export interface Expense extends ExpenseText {
  path: NotePath;
  line: number;
  raw: string;
}

export const CATEGORIES = ['Food', 'Transport', 'Home', 'Study', 'Health', 'Fun', 'Clothes', 'Travel', 'Bills', 'Other'] as const;
export type Category = (typeof CATEGORIES)[number];

const KINDS: [Category, RegExp][] = [
  ['Food', /\b(?:food|grocer\w*|lunch|dinner|breakfast|brunch|snacks?|coffee|tea|pizza|burgers?|restaurant|cafe|cafeteria|caf|takeout|takeaway|uber ?eats|doordash|skip(?: ?the ?dishes)?|starbucks|tim hortons|mcdonald\w*|subway sandwich|chipotle|drinks?|protein|supermarket|eggs|milk|bread|meal\w*)\b/i],
  ['Transport', /\b(?:uber|lyft|taxi|cab|bus|train|metro|subway|transit|presto|gas|fuel|petrol|parking|car wash|bike|scooter)\b/i],
  ['Home', /\b(?:rent|furniture|ikea|laundry|cleaning|kitchen|bedding|lamp|household|dorm)\b/i],
  ['Study', /\b(?:textbooks?|books?|tuition|course|exam|printing|stationery|notebooks?|pens?|calculator|school|university)\b/i],
  ['Health', /\b(?:gym|doctor|dentist|pharmacy|medicine|vitamins?|creatine|haircut|barber|shampoo|physio\w*|glasses|supplements?)\b/i],
  ['Clothes', /\b(?:clothes|shoes|sneakers|shirts?|t-?shirts?|jacket|hoodie|pants|jeans|socks|coat)\b/i],
  ['Travel', /\b(?:flights?|hotel|airbnb|airline|luggage|trip|visa fee|passport)\b/i],
  ['Bills', /\b(?:phone bill|internet|electricity|water bill|insurance|hydro|bank fees?|fine|tax(?:es)?|subscription)\b/i],
  ['Fun', /\b(?:movies?|cinema|games?|steam|concert|tickets?|bar|club|party|bowling|gifts?|presents?|museum)\b/i],
];
export const categoryOf = (what: string): Category => KINDS.find(([, words]) => words.test(what))?.[0] ?? 'Other';
export const readCategory = (text: string): Category | null => CATEGORIES.find((one) => one.toLowerCase() === text.trim().toLowerCase()) ?? null;

const plain = (text: string): string => text.replace(/[|\n[\]<>#]+/g, ' ').replace(/\s+/g, ' ').trim();
export const writeExpense = ({ day, what, amount, currency, category }: ExpenseText): string => `${day} | ${plain(what)} | ${amount.toFixed(2)}${currency ? ` ${currency}` : ''} | ${category}`;

export function readExpense(text: string): ExpenseText | null {
  const [day = '', what = '', price = '', kind = ''] = text.split('|').map((part) => part.trim());
  const amount = readAmount(price);
  return isDay(day) && what && amount ? { day, what, amount: amount.value, currency: amount.currency, category: readCategory(kind) ?? categoryOf(what) } : null;
}

/** The latest first. */
export const readExpenses = (notes: Iterable<NoteMeta>, settings: Pick<Settings, 'folders'>): Expense[] =>
  [...notes]
    .filter((note) => isOfType(note, 'expenses', settings))
    .flatMap(({ path, entries = [] }) => entries.flatMap(({ line, text }) => {
      const read = readExpense(text);
      return read ? [{ ...read, path, line, raw: text }] : [];
    }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.line - a.line);

/** The same thing on the same day for the same money. A mail about it is often read twice. */
export const isSameExpense = (a: ExpenseText, b: ExpenseText): boolean => a.day === b.day && a.amount === b.amount && a.currency === b.currency && plain(a.what).toLowerCase() === plain(b.what).toLowerCase();

export interface Span {
  from: string;
  to: string;
  /** "this month" */
  name: string;
}

export function spanNamed(name: string, today: string): Span | null {
  const text = name.trim().toLowerCase();
  const month = today.slice(0, 8);
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const lastEnd = addDays(`${month}01`, -1);
  const spans: Record<string, [string, string]> = {
    today: [today, today],
    yesterday: [addDays(today, -1), addDays(today, -1)],
    'this week': [monday, today],
    'last week': [addDays(monday, -7), addDays(monday, -1)],
    'this month': [`${month}01`, today],
    'last month': [`${lastEnd.slice(0, 8)}01`, lastEnd],
    'this year': [`${today.slice(0, 5)}01-01`, today],
  };
  const span = spans[text];
  return span ? { from: span[0], to: span[1], name: text } : null;
}

export const within = <T extends { day: string }>(list: T[], { from, to }: Pick<Span, 'from' | 'to'>): T[] => list.filter(({ day }) => day >= from && day <= to);

/** Sums by currency, the largest first. They are never added together. */
export function sums(list: Pick<ExpenseText, 'amount' | 'currency'>[]): { currency: string | null; amount: number }[] {
  const cents = new Map<string | null, number>();
  for (const { amount, currency } of list) cents.set(currency, (cents.get(currency) ?? 0) + Math.round(amount * 100));
  return Array.from(cents, ([currency, amount]) => ({ currency, amount: amount / 100 })).sort((a, b) => b.amount - a.amount);
}
export const sayMoney = (list: { currency: string | null; amount: number }[]): string => listed(list.map(({ amount, currency }) => money(amount, currency)));

/** What each kind cost in one currency, the most first. */
export const byCategory = (list: Expense[], currency: string | null): { category: Category; amount: number }[] =>
  [...Map.groupBy(list.filter((one) => one.currency === currency), ({ category }) => category)].map(([category, some]) => ({ category, amount: sums(some)[0]!.amount })).sort((a, b) => b.amount - a.amount);

/** The answer to "How much did I spend on food this month?" */
export function saySpent(all: Expense[], span: Span, category: Category | null): string {
  const list = within(all, span).filter((one) => !category || one.category === category);
  const on = category ? ` on ${category.toLowerCase()}` : '';
  if (!list.length) return `Nothing is written down${on} for ${span.name}.`;
  const total = sums(list);
  const [most, next] = byCategory(list, total[0]!.currency);
  const biggest = list.reduce((a, b) => (b.amount > a.amount ? b : a));
  const more = category || !next ? (list.length > 1 ? ` The biggest was ${biggest.what} for ${money(biggest.amount, biggest.currency)}.` : '') : ` Most of it was ${most!.category.toLowerCase()}, ${money(most!.amount, total[0]!.currency)}.`;
  return `You spent ${sayMoney(total)}${on} ${span.name}.${more}`;
}

/* ---------- What somebody says ---------- */

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const MONEY = String.raw`(?:(CA\$|US\$|C\$|A\$|[$£€])\s?(${NUMBER})|(${NUMBER})\s?(canadian dollars|us dollars|dollars?|bucks|euros?|pounds|quid|cad|usd|eur|gbp|cents)\b)(?:\s+and\s+(\d{1,2})(?:\s+cents)?(?=\s|$))?`;
const DOLLARS = new Set(['CAD', 'USD', 'AUD', 'NZD', 'SGD', 'HKD']);

/** "$" is the dollar of the place where somebody lives. */
export function currencyOf(word: string, home: string | null): string | null {
  const text = word.toLowerCase();
  if (/^(?:ca\$|c\$|cad|canadian dollars)$/.test(text)) return 'CAD';
  if (/^(?:us\$|usd|us dollars)$/.test(text)) return 'USD';
  if (text === 'a$') return 'AUD';
  if (/^(?:€|eur|euros?)$/.test(text)) return 'EUR';
  if (/^(?:£|gbp|pounds|quid)$/.test(text)) return 'GBP';
  return home && DOLLARS.has(home) ? home : 'USD';
}

const SPENT = [
  new RegExp(String.raw`^(?:i(?:'ve| have)? )?(?:just )?(?:also )?(?:spent|paid|dropped)\s+(?:about |around )?${MONEY}\s+(?:on|for)\s+(.+)$`, 'i'),
  new RegExp(String.raw`^(?:please )?(?:log|add|track|write down|note|record)\s+(?:an? )?(?:expense of |expense: ?|cost of )?${MONEY}\s+(?:on|for)\s+(.+)$`, 'i'),
  new RegExp(String.raw`^${MONEY}\s+(?:on|for)\s+(.+)$`, 'i'),
];
const COST = new RegExp(String.raw`^(?:my |the )?(.{2,60}?)\s+(?:cost(?: me)?|was|were|came to)\s+(?:about |around )?${MONEY}(?:\s+(today|yesterday))?$`, 'i');

/** "I paid 45.50 for", but not "I spent 2 hours on". */
const BARE = /^(i(?:'ve| have)? (?:just )?(?:also )?(?:spent|paid|dropped) (?:about |around )?)(\d+(?:\.\d{1,2})?)(?= (?:on|for) )/i;

/** "I spent 12 dollars on lunch yesterday". Null when there is more to it than one thing. */
export function readSpent(said: string, today: string, home: string | null): ExpenseText | null {
  // "Twenty bucks" is a number too, and whoever has one currency leaves its name out.
  const plainly = digits(said.replace(/^(?:hey |ok(?:ay)?,? )?(?:atlas,? )?/i, '').replace(/[.!]+$/, '').trim());
  const text = home ? plainly.replace(BARE, (_, start: string, number: string) => start + (DOLLARS.has(home) ? `$${number}` : `${number} ${home}`)) : plainly;
  let what: string | undefined, found: (string | undefined)[] = [];
  for (const pattern of SPENT) {
    const match = pattern.exec(text);
    if (match) [found, what] = [match.slice(1, 6), match[6]];
    if (match) break;
  }
  if (!what) {
    const match = COST.exec(text);
    if (!match) return null;
    [what, found] = [`${match[1]}${match[7] ? ` ${match[7]}` : ''}`, match.slice(2, 7)];
  }
  if (new RegExp(MONEY, 'i').test(what)) return null;
  const [sign, before, after, word, cents] = found;
  let amount = Number((before ?? after)!.replaceAll(',', ''));
  if (word?.toLowerCase() === 'cents') amount /= 100;
  if (cents) amount += Number(cents) / 100;
  let day = today;
  const words = what.trim().split(' ');
  for (let i = words.length - 1; i > 0 && i >= words.length - 3; i--) {
    const end = words.slice(i).join(' ').replace(/^(?:on|last) /i, '');
    const isLast = /^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/i.test(end);
    const read = /^(?:today|tonight)$/i.test(end) ? today : /^yesterday$|^last night$/i.test(words.slice(i).join(' ')) ? addDays(today, -1) : isLast ? readDay(end, today) : null;
    if (!read) continue;
    // Money is spent before it is written down.
    day = read > today ? addDays(read, -7) : read;
    what = words.slice(0, i).join(' ').replace(/ (?:on|last)$/i, '');
    break;
  }
  what = plain(what.replace(/^(?:an?|the|my|some) /i, ''));
  if (!what || what.length > 80 || !(amount > 0) || amount >= 1e6) return null;
  return { day, what: what.charAt(0).toUpperCase() + what.slice(1), amount, currency: currencyOf(sign ?? word ?? '$', home), category: categoryOf(what) };
}

export interface CostQuestion {
  span: Span;
  category: Category | null;
}
const ASKS = /^(?:how much (?:money )?(?:did|have) i (?:spen[dt]|paid|pay)|what (?:did|have) i spen[dt]|what are my (?:expenses|costs)|(?:show|tell) me my (?:expenses|costs|spending))(?: (?:on|for) ([a-z ]+?))?(?: (?:for )?(today|yesterday|this week|last week|this month|last month|this year|so far))?\??$/i;

/** "How much did I spend on food this month?" Null for anything that has to be looked for. */
export function readCosts(said: string, today: string): CostQuestion | null {
  const [match, on, when] = ASKS.exec(said.trim()) ?? [];
  if (!match) return null;
  const subject = on && !spanNamed(on, today) ? on : null;
  const category = subject ? (readCategory(subject) ?? categoryOf(subject)) : null;
  if (category === 'Other' && subject?.toLowerCase() !== 'other') return null;
  return { span: spanNamed(when && when !== 'so far' ? when : (on && spanNamed(on, today) ? on : 'this month'), today)!, category };
}

export const sayExpense = ({ what, amount, currency, day }: ExpenseText, today: string): string => `${what}, ${money(amount, currency)}${day === today ? '' : `, ${sayDay(day, today)}`}`;
