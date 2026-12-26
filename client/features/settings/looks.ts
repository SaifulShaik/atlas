import type { Area, BrainRegion } from '../../../shared/types.ts';

/** Names of the colour steps --area-0 to --area-7. */
export const COLORS = ['Violet', 'Teal', 'Blue', 'Red', 'Ochre', 'Sky blue', 'Magenta', 'Green'];

export const LOBES: Partial<Record<BrainRegion, string>> = {
  'frontal-left': 'front left',
  'frontal-right': 'front right',
  'parietal-left': 'top left',
  'parietal-right': 'top right',
  'temporal-left': 'left side',
  'temporal-right': 'right side',
  'occipital-left': 'back left',
  'occipital-right': 'back right',
};

/** Colour steps that look the same to some people with colour blindness, in the dark or the light theme. */
const ALIKE = ['1-3', '1-6', '3-4', '5-6'];

/** Lobes that touch on the surface of the brain. */
const TOUCHING = [
  'frontal-left frontal-right',
  'parietal-left parietal-right',
  'occipital-left occipital-right',
  'frontal-left parietal-left',
  'frontal-left temporal-left',
  'parietal-left temporal-left',
  'parietal-left occipital-left',
  'temporal-left occipital-left',
  'frontal-right parietal-right',
  'frontal-right temporal-right',
  'parietal-right temporal-right',
  'parietal-right occipital-right',
  'temporal-right occipital-right',
];

/** Areas next to each other in the brain whose colours are easy to mix up. */
export function mixUps(areas: Area[]): [Area, Area][] {
  return areas.flatMap((a, i) =>
    areas
      .slice(i + 1)
      .filter((b) => ALIKE.includes([a.hue, b.hue].sort().join('-')) && TOUCHING.some((pair) => pair === `${a.region} ${b.region}` || pair === `${b.region} ${a.region}`))
      .map((b): [Area, Area] => [a, b]),
  );
}

/** Gives an area a colour. When another area has it, the two swap. */
export function recolor(areas: Area[], id: string, hue: number): Area[] {
  const old = areas.find((area) => area.id === id)?.hue ?? hue;
  return areas.map((area) => (area.id === id ? { ...area, hue } : area.hue === hue ? { ...area, hue: old } : area));
}

/** Moves an area up or down in the list. */
export function shift(areas: Area[], id: string, by: -1 | 1): Area[] {
  const at = areas.findIndex((area) => area.id === id);
  const area = areas[at];
  if (!area || !areas[at + by]) return areas;
  return areas.toSpliced(at, 1).toSpliced(at + by, 0, area);
}
