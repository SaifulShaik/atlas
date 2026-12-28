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

it('asks about the day only at real times that somebody chose', () => {
  expect(readSettings({}).talk).toEqual({ model: 'haiku', morning: null, evening: null });
  const chosen = readSettings({ talk: { morning: '07:30', evening: '21:00', model: 'sonnet' } });
  expect(chosen.talk).toEqual({ model: 'sonnet', morning: '07:30', evening: '21:00' });
  expect(readSettings({ talk: { morning: null, evening: '25:00', model: '--tools Bash' } }, chosen).talk).toEqual({ model: 'sonnet', morning: null, evening: '21:00' });
});
