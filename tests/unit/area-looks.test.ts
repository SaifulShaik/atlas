import { expect, it } from 'vitest';
import { mixUps, recolor, shift } from '../../client/features/settings/looks.ts';
import { DEFAULT_AREAS, makeArea } from '../../shared/areas.ts';

const ids = (areas: { id: string }[]): string[] => areas.map((area) => area.id);

it('swaps a colour that another area has', () => {
  const areas = recolor(DEFAULT_AREAS, 'sales', 0);
  expect(areas.find((area) => area.id === 'sales')!.hue).toBe(0);
  expect(areas.find((area) => area.id === 'strategy')!.hue).toBe(4);
  expect(new Set(areas.map((area) => area.hue)).size).toBe(8);
});

it('warns only about similar colours on lobes that touch', () => {
  expect(mixUps(DEFAULT_AREAS)).toEqual([]);
  // Red at the front left, next to teal at the front right.
  expect(mixUps(recolor(DEFAULT_AREAS, 'strategy', 3)).map(ids)).toEqual([['strategy', 'product']]);
});

it('moves areas and stops at the ends', () => {
  expect(ids(shift(DEFAULT_AREAS, 'product', -1)).slice(0, 3)).toEqual(['product', 'strategy', 'engineering']);
  expect(shift(DEFAULT_AREAS, 'strategy', -1)).toBe(DEFAULT_AREAS);
  expect(shift(DEFAULT_AREAS, 'gone', 1)).toBe(DEFAULT_AREAS);
});

it('gives a new area the free lobe and colour', () => {
  const areas = DEFAULT_AREAS.filter((area) => area.id !== 'sales');
  expect(makeArea('Support', 'Support', areas)).toEqual({ id: 'support', name: 'Support', folder: 'Support', region: 'temporal-right', hue: 4, purpose: '' });
  expect(makeArea('People', 'Team', areas).id).toBe('people-2');
});
