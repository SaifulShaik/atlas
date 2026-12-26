import { expect, it } from 'vitest';
import { hasCardNumber, money, readAmount } from '../../shared/money.ts';

it('reads amounts the way people write them', () => {
  const read = (text: string): unknown => {
    const amount = readAmount(text);
    return amount && [amount.value, amount.currency];
  };
  expect(read('12')).toEqual([12, null]);
  expect(read('12.5')).toEqual([12.5, null]);
  expect(read('12,50 €')).toEqual([12.5, 'EUR']);
  expect(read('£1,392')).toEqual([1392, 'GBP']);
  expect(read('1.392,00 EUR')).toEqual([1392, 'EUR']);
  expect(read("CHF 1'200.50")).toEqual([1200.5, 'CHF']);
  expect(read('US$9')).toEqual([9, 'USD']);
  expect(read('0')).toEqual([0, null]);
});

it('does not guess', () => {
  for (const text of ['', 'free', '-5', '12-15', '1.2.3', '1,39,2', '12 per seat', '£12€', '5 apples', '99999999999']) expect(readAmount(text), text).toBeNull();
});

it('writes amounts with as many digits as they need', () => {
  expect([money(1392, 'GBP'), money(12.5, 'EUR'), money(9, null), money(3, 'XYZ')].map((text) => text.replace(/\u00a0/g, ' '))).toEqual(['£1,392', '€12.50', '9', 'XYZ 3']);
});

it('sees a card number, and not every long number', () => {
  // The number every payment company uses for tests.
  expect(hasCardNumber('Card 4242 4242 4242 4242')).toBe(true);
  expect(hasCardNumber('4242-4242-4242-4242')).toBe(true);
  expect(hasCardNumber('Contract 4242 4242 4242 4241')).toBe(false);
  expect(hasCardNumber('Customer 20260304')).toBe(false);
});
