import { expect, it } from 'vitest';
import { changeOf, checkForm, emptyForm } from '../../client/features/subscriptions/form.ts';

const form = { ...emptyForm('EUR'), name: 'Server' };

it('keeps card numbers out of every field', () => {
  for (const name of ['name', 'price', 'owner', 'link'] as const) expect(checkForm({ ...form, [name]: '4242 4242 4242 4242' })[name], name).toContain('never keeps');
  expect(checkForm(form)).toEqual({});
});

it('says what cannot be read', () => {
  expect(Object.keys(checkForm({ ...form, name: ' ', price: 'cheap', currency: 'money', noticeDays: 'two', link: 'javascript:alert(1)' })).sort()).toEqual(['currency', 'link', 'name', 'noticeDays', 'price']);
});

it('writes only what somebody changed', () => {
  expect(changeOf({ ...form, owner: 'Ana', next: '2026-03-31' }, form)).toEqual({ owner: 'Ana', next: '2026-03-31', 'pay day': null });
  expect(changeOf({ ...form, price: '$12.50' }, form)).toEqual({ price: 12.5, currency: 'USD' });
  expect(changeOf({ ...form, owner: '' }, { ...form, owner: 'Ana' })).toEqual({ owner: null });
});
