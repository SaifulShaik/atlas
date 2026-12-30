import { describe, expect, it } from 'vitest';
import { readCosts, readExpense, readExpenses, readSpent, saySpent, spanNamed, writeExpense } from '../../shared/expenses.ts';
import { parseNote } from '../../shared/parse.ts';

const today = '2031-04-09';
const settings = { folders: { templates: 'Templates' } } as never;

describe('expenses', () => {
  it.each([
    ['I spent 12 dollars on lunch', 'Lunch', 12, 'CAD', today, 'Food'],
    ['I just spent $12.50 on coffee yesterday', 'Coffee', 12.5, 'CAD', '2031-04-08', 'Food'],
    ['paid 45 bucks for an uber', 'Uber', 45, 'CAD', today, 'Transport'],
    ['I spent 12 dollars and 50 cents on a movie on Monday', 'Movie', 12.5, 'CAD', '2031-04-07', 'Fun'],
    ['log 20 euros for shoes', 'Shoes', 20, 'EUR', today, 'Clothes'],
    ['My textbook cost 1,240.99 US dollars', 'Textbook', 1240.99, 'USD', today, 'Study'],
    ['groceries were $80 yesterday', 'Groceries', 80, 'CAD', '2031-04-08', 'Food'],
  ])('hears "%s"', (said, what, amount, currency, day, category) => {
    expect(readSpent(said, today, 'CAD')).toEqual({ what, amount, currency, day, category });
  });

  it('leaves the rest to Claude', () => {
    for (const said of ['I spent 12 dollars on lunch and 8 dollars on coffee', 'I spent two hours on homework', 'I spent 3 hours on math', 'how much did I spend', 'I paid for lunch']) expect(readSpent(said, today, 'CAD'), said).toBeNull();
    expect(readSpent('I spent 12 dollars on lunch', today, 'EUR')?.currency).toBe('USD');
  });

  it('hears what is asked', () => {
    expect(readCosts('how much did I spend this month?', today)).toEqual({ span: { from: '2031-04-01', to: today, name: 'this month' }, category: null });
    expect(readCosts('how much have I spent on food this week', today)).toMatchObject({ span: { from: '2031-04-07' }, category: 'Food' });
    expect(readCosts('How much did I spend on coffee last month', today)).toMatchObject({ span: { from: '2031-03-01', to: '2031-03-31' }, category: 'Food' });
    expect(readCosts('how much did I spend on Mia', today)).toBeNull();
    expect(spanNamed('last week', today)).toMatchObject({ from: '2031-03-31', to: '2031-04-06' });
  });

  it('come back from a note as they were written, and add up by currency', () => {
    const lunch = { day: today, what: 'Lunch | with [[Ana]]', amount: 12.1, currency: 'CAD', category: 'Food' as const };
    expect(readExpense(writeExpense(lunch))).toEqual({ ...lunch, what: 'Lunch with Ana' });
    const body = [lunch, { ...lunch, what: 'Bus', amount: 3.2, category: 'Transport' as const }, { ...lunch, what: 'Book', amount: 9, currency: 'EUR' }].map((one) => `- ${writeExpense(one)}`).join('\n');
    const note = parseNote({ path: 'Money/Expenses 2031-04.md', content: `---\ntype: expenses\n---\n\n${body}\n- no line of ours\n`, created: 0, modified: 0, rev: '', areas: [] });
    const all = readExpenses([note], settings);
    expect(all.map(({ what }) => what)).toEqual(['Book', 'Bus', 'Lunch with Ana']);
    expect(saySpent(all, spanNamed('this month', today)!, null)).toBe('You spent CA$15.30 and €9 this month. Most of it was food, CA$12.10.');
    expect(saySpent(all, spanNamed('yesterday', today)!, null)).toBe('Nothing is written down for yesterday.');
  });
});
