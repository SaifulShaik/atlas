/** How often something is paid. */
export type Every = 'week' | 'month' | 'quarter' | 'year';

export const EVERY: Every[] = ['week', 'month', 'quarter', 'year'];

/** Reads "monthly", "a year", "every 3 months" and the like. */
export function readEvery(text: string): Every | null {
  const word = text.trim().toLowerCase().replace(/^(?:every|each|per|a|an|\/|1)\s*/, '');
  if (/^(?:weeks?|weekly|wk)$/.test(word)) return 'week';
  if (/^(?:months?|monthly|mo)$/.test(word)) return 'month';
  if (/^(?:quarters?|quarterly|3 months|three months)$/.test(word)) return 'quarter';
  if (/^(?:years?|yearly|annual|annually|yr|12 months)$/.test(word)) return 'year';
  return null;
}
