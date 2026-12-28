import { expect, it } from 'vitest';
import { EVERY_DAY } from '../../shared/repeats.ts';
import type { Item } from '../../shared/talk/items.ts';
import { receiptOf, sayReceipts } from '../../shared/talk/receipt.ts';

const names = { today: '2026-12-28', inbox: 'Inbox', placeName: (folder: string) => folder.split('/').join(' / ') };
const step = (name: string): Item => ({ do: 'step', kind: 'take', step: { name, start: null, length: null, amount: null, days: EVERY_DAY } });
const note = (title: string, folder: string): Item => ({ do: 'note', title, text: title, spot: { folder, isNew: false } });
const task = (text: string, due: string | null): Item => ({ do: 'task', text, due });

it('names each saved thing with its place', () => {
  expect(receiptOf(step('Creatine'), names)).toEqual({ where: 'Routine', what: 'Creatine, every day' });
  expect(receiptOf(task('Call Ana', '2027-01-01'), names)).toEqual({ where: 'Task', what: 'Call Ana, Friday' });
  expect(receiptOf(note('Kiosk', 'Sales/Towns'), names)).toEqual({ where: 'Sales / Towns', what: 'Kiosk' });
});

it('says it in one sentence', () => {
  expect(sayReceipts([step('Creatine'), step('Vitamin D'), task('Call Ana', '2027-01-01')], names)).toBe("Creatine and Vitamin D are in your routine, and there's a task for Friday.");
  expect(sayReceipts([note('Kiosk', 'Sales')], names)).toBe("There's a note in Sales.");
  expect(sayReceipts([note('Kiosk', 'Inbox')], names)).toBe("One note waits in the inbox, because I wasn't sure where to put it.");
  expect(sayReceipts([{ do: 'folder', spot: { folder: 'Recipes', isNew: true } }, note('Soup', 'Recipes')], names)).toBe("There's a note in Recipes.");
  expect(sayReceipts([], names)).toBe('');
});

it('stays short when it is a lot', () => {
  expect(sayReceipts([...['A', 'B', 'C', 'D'].map(step), ...['A', 'B', 'C'].map((text) => task(text, null))], names)).toBe('4 things are in your routine, and there are 3 new tasks.');
});
