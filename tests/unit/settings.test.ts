import { expect, it } from 'vitest';
import { readSettings } from '../../server/settings.ts';

it('reads the days of reminders and the red of the brain, and survives nonsense', () => {
  const read = (reminders: unknown, showDefects?: unknown) => {
    const { reminders: { days }, brain } = readSettings({ reminders, brain: { showDefects } });
    return [days, brain.showDefects];
  };
  expect(read(undefined)).toEqual([3, true]);
  expect(read({ days: 0 }, false)).toEqual([0, false]);
  expect(read({ days: 14 }, 'no')).toEqual([14, true]);
  for (const days of [-1, 1000, Number.NaN, '7', null, [], {}]) {
    const [found] = read({ days }) as [number];
    expect(Number.isInteger(found) && found >= 0 && found <= 90, String(days)).toBe(true);
  }
});
