import { type Subscription } from '../../../shared/subscriptions.ts';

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
