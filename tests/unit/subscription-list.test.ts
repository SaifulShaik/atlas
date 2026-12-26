import { expect, it } from 'vitest';
import { readCells, readSubscriptionList } from '../../shared/subscription-list.ts';

const plain = (text: string) => readSubscriptionList(text).rows.map(({ name, props }) => [name, props.price, props.currency, props.every, props.next]);

it('reads a file with names above the columns', () => {
  const list = readSubscriptionList('Service,Cost,Currency,Billing,Renews on,Owner\nServer,"1,080",GBP,yearly,2026-05-02,Jory\n"Boards, spare",12.5,EUR,monthly,,\n');
  expect(list.skipped).toEqual([]);
  expect(list.rows.map(({ name, props }) => [name, props.price, props.currency, props.every, props.next, props.owner])).toEqual([
    ['Server', 1080, 'GBP', 'year', '2026-05-02', 'Jory'],
    ['Boards, spare', 12.5, 'EUR', 'month', undefined, undefined],
  ]);
});

it('reads a table from a note, and takes how often from the name of the column', () => {
  expect(plain('| What | With | A year | Renews on |\n| --- | --- | --- | --- |\n| Room | the baker | £4,200 | 2026-09-01 |\n')).toEqual([['Room', 4200, 'GBP', 'year', '2026-09-01']]);
});

it('guesses the columns of a plain list', () => {
  expect(plain('Phone cards; 116 £; month; 2026-03-31\nServer; 90; USD; monthly\nLogo')).toEqual([
    ['Phone cards', 116, 'GBP', 'month', '2026-03-31'],
    ['Server', 90, 'USD', 'month', undefined],
    ['Logo', undefined, undefined, undefined, undefined],
  ]);
});

it('leaves out card numbers and lines without a name, and says so', () => {
  const { rows, skipped } = readSubscriptionList('Server, 4242 4242 4242 4242\n12, 2026-03-04\n');
  expect(rows).toEqual([]);
  expect(skipped.map(({ why }) => why)).toEqual(['It holds a card number, which Atlas does not keep.', 'It has no name.']);
  expect(skipped[0]!.text).not.toContain('4242 4242');
});

it('makes nothing out of nothing', () => {
  expect(readSubscriptionList('')).toEqual({ rows: [], skipped: [] });
  expect(readCells('a,"b ""c"", d"')).toEqual([['a', 'b "c", d']]);
});
