const SIGNS: Record<string, string> = { '£': 'GBP', '€': 'EUR', '$': 'USD', '¥': 'JPY', '₹': 'INR', 'A$': 'AUD', 'C$': 'CAD', 'US$': 'USD' };

/** Three letters such as EUR, from a code or a sign. Null when it is neither. */
export function readCurrency(text: string): string | null {
  const word = text.trim().toUpperCase();
  return SIGNS[word] ?? (/^[A-Z]{3}$/.test(word) ? word : null);
}

export interface Amount {
  value: number;
  /** Null when only a number was written. */
  currency: string | null;
}

/** Reads "12.50", "12,50 €", "£1,392" and "EUR 9". Anything else, also a minus, is null: a wrong guess would spoil every total. */
export function readAmount(text: string): Amount | null {
  const [, before = '', digits = '', after = ''] = /^([^\d.,\s-]*)\s*(\d[\d.,\s'’]*)\s*([^\d.,\s-]*)$/u.exec(text.trim()) ?? [];
  if (!digits || (before && after)) return null;
  const sign = before || after;
  const currency = sign ? readCurrency(sign) : null;
  if (sign && !currency) return null;
  const number = digits.trim().replace(/[\s'’]/g, '');
  // The last point or comma is the decimal one, unless three digits follow, as in 1,392.
  const [, whole = '', part = ''] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(number) ?? [];
  if (!/^\d+(?:([.,])\d{3}(?:\1\d{3})*)?$/.test(whole)) return null;
  const value = Number(`${whole.replace(/[.,]/g, '')}.${part || 0}`);
  return Number.isFinite(value) && value < 1e9 ? { value, currency } : null;
}

/** "£1,392" or "€12.50". Without a currency only the number. */
export function money(value: number, currency: string | null): string {
  const cents = Math.round(value * 100);
  const digits = { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 };
  const amount = cents / 100;
  if (!currency) return amount.toLocaleString('en-GB', digits);
  try {
    return amount.toLocaleString('en-GB', { style: 'currency', currency, ...digits });
  } catch {
    return `${currency} ${amount.toLocaleString('en-GB', digits)}`;
  }
}

/** Finds something that is most likely the number of a payment card. Atlas must never keep one. */
export function hasCardNumber(text: string): boolean {
  return [...text.matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g)].some(([found]) => {
    const digits = [...found.replace(/\D/g, '')].reverse().map(Number);
    const sum = digits.reduce((all, digit, i) => all + (i % 2 ? (digit > 4 ? digit * 2 - 9 : digit * 2) : digit), 0);
    return sum % 10 === 0;
  });
}
