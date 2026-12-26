import { hasCardNumber, readAmount, readCurrency } from '../../../shared/money.ts';
import type { Change } from '../../../shared/records.ts';
import { webLink, type Subscription } from '../../../shared/subscriptions.ts';

/** Everything in the form is text, as it was typed. */
export interface FormValues {
  name: string;
  price: string;
  currency: string;
  every: string;
  next: string;
  trial: boolean;
  owner: string;
  category: string;
  noticeDays: string;
  remindDays: string;
  link: string;
}

/** A new one starts with the currency of the others. */
export const emptyForm = (currency: string | null): FormValues => ({ name: '', price: '', currency: currency ?? '', every: 'month', next: '', trial: false, owner: '', category: '', noticeDays: '', remindDays: '', link: '' });

export const formOf = (sub: Subscription): FormValues => ({
  name: sub.title,
  price: sub.price === null ? '' : String(sub.price),
  currency: sub.currency ?? '',
  every: sub.every ?? '',
  next: sub.next ?? '',
  trial: sub.status === 'trial',
  owner: sub.owner ?? '',
  category: sub.category ?? '',
  noticeDays: sub.noticeDays === null ? '' : String(sub.noticeDays),
  remindDays: sub.remindDays === null ? '' : String(sub.remindDays),
  link: sub.link ?? '',
});

export type FormProblems = Partial<Record<keyof FormValues, string>>;

const CARD = 'This looks like a card number. Atlas never keeps those.';
const days = (text: string): boolean => !text.trim() || /^\d{1,3}$/.test(text.trim());

export function checkForm(values: FormValues): FormProblems {
  const problems: FormProblems = {};
  if (!values.name.trim()) problems.name = 'Give it a name.';
  if (values.price.trim() && !readAmount(values.price)) problems.price = 'Write a number, such as 12.50.';
  if (values.currency.trim() && !readCurrency(values.currency)) problems.currency = 'Three letters, such as EUR.';
  if (!days(values.noticeDays)) problems.noticeDays = 'Write a number of days.';
  if (!days(values.remindDays)) problems.remindDays = 'Write a number of days.';
  if (values.link.trim() && !webLink(values.link.trim())) problems.link = 'Start with https://';
  for (const [name, value] of Object.entries(values)) if (typeof value === 'string' && hasCardNumber(value)) problems[name as keyof FormValues] = CARD;
  return problems;
}

const text = (value: string): string | null => value.trim() || null;
const count = (value: string): number | null => (value.trim() ? Number(value) : null);

const WRITE: { [K in Exclude<keyof FormValues, 'name'>]: (values: FormValues) => Change } = {
  price: ({ price }) => ({ price: readAmount(price)?.value ?? null }),
  currency: ({ currency, price }) => ({ currency: readAmount(price)?.currency ?? readCurrency(currency) }),
  every: ({ every }) => ({ every: text(every) }),
  // A day picked by hand is the real one.
  next: ({ next }) => ({ next: text(next), 'pay day': null }),
  trial: ({ trial }) => ({ status: trial ? 'trial' : 'active' }),
  owner: ({ owner }) => ({ owner: text(owner) }),
  category: ({ category }) => ({ category: text(category) }),
  noticeDays: ({ noticeDays }) => ({ 'notice days': count(noticeDays) }),
  remindDays: ({ remindDays }) => ({ 'remind days': count(remindDays) }),
  link: ({ link }) => ({ link: text(link) }),
};

/** The properties to write. What nobody touched stays as it was written, even when Atlas cannot read it. */
export function changeOf(values: FormValues, before: FormValues | null): Change {
  const change: Change = {};
  for (const key of Object.keys(WRITE) as (keyof typeof WRITE)[]) {
    const touched = before ? values[key] !== before[key] || (key === 'currency' && values.price !== before.price && !!readAmount(values.price)?.currency) : true;
    if (touched) Object.assign(change, WRITE[key](values));
  }
  return change;
}
