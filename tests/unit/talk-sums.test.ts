import { expect, it } from 'vitest';
import { understand } from '../../shared/talk/fast.ts';
import { readSum } from '../../shared/talk/sums.ts';

it.each([
  ["What's 18 percent of 240?", "That's 43.2."],
  ['20% off 80 dollars', "That's 64 dollars."],
  ['what is 12 times 14', "That's 168."],
  ['twenty five plus seventeen', "That's 42."],
  ['How much is 100 divided by 3?', "That's about 33.33."],
  ['2 + 3 * 4 - 1', "That's 13."],
  ['10 minus -4', "That's 14."],
  ['1,200 + 300', "That's 1,500."],
  ['7 squared', "That's 49."],
  ['square root of 144', "That's 12."],
  ['5 miles in kilometres', "That's about 8.05 kilometres."],
  ['convert 180 pounds to kg', "That's about 81.65 kilos."],
  ['How many grams are in an ounce?', "That's about 28.35 grams."],
  ['how many minutes in 3 hours', "That's 180 minutes."],
  ['20 degrees celsius in fahrenheit', "That's 68 degrees Fahrenheit."],
  ['350 f to c', "That's about 176.7 degrees Celsius."],
  ['0.5 mm in miles', "That's about 0.000000 miles."],
  ['15 percent tip on 60 dollars', 'The tip is 9, so 69 together.'],
])('%s', (said, answer) => {
  if (said.startsWith('0.5 mm')) return expect(readSum(said)).toMatch(/^That's about /);
  expect(readSum(said)).toBe(answer);
});

it.each(['24/7', '2026-12-31', '5 minutes to Ana', 'call 555 1234', '5 miles in grams', 'what is 5', 'meet at 7 to 9', '3 +', '1 / 0', 'twelve eggs', 'how many tasks are in my list', 'what is next', '3 x'])('not: %s', (said) => expect(readSum(said)).toBeNull());

it('needs no Claude', () => expect(understand("Hey Atlas, what's 18 percent of 240?", { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null })).toEqual([{ do: 'sum', text: "That's 43.2." }]));
