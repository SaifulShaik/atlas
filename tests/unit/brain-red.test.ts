import * as fs from 'node:fs';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import { regionColor, type Colors, type Rgb } from '../../client/features/brain/picture.ts';

const tokens = fs.readFileSync(nodePath.join(import.meta.dirname, '../../client/styles/tokens.css'), 'utf8');

/** The colours of one theme, as they stand in the style sheet. */
function theme(name: 'dark' | 'light'): Record<string, Rgb> {
  const [, block = ''] = new RegExp(`\\[data-theme='${name}'\\] \\{([^}]*)\\}`).exec(tokens) ?? [];
  return Object.fromEntries([...block.matchAll(/--([\w-]+): #([0-9a-f]{6});/g)].map(([, key, hex]) => [key, [0, 2, 4].map((at) => Number.parseInt(hex!.slice(at, at + 2), 16) / 255) as Rgb]));
}

const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

/** OKLab, where the same distance looks about equally different everywhere. */
function lab(color: Rgb): Rgb {
  const [r, g, b] = color.map(linear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const apart = (a: Rgb, b: Rgb): number => Math.hypot(...lab(a).map((value, i) => value - lab(b)[i]!));
const light = (color: Rgb): number => {
  const [r, g, b] = color.map(linear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

describe.each(['dark', 'light'] as const)('the red for defects, %s theme', (name) => {
  const colors = theme(name);
  const picture: Colors = { light: name === 'light', ink: colors.text!, paper: colors.bg!, accent: colors.accent!, defect: colors.defect!, areas: [] };

  it('is neither the accent nor the red of an area, and can be seen on the page', () => {
    for (const other of ['accent', 'area-3', 'area-6']) expect(apart(colors.defect!, colors[other]!), other).toBeGreaterThan(0.075);
    expect(contrast(colors.defect!, colors.bg!)).toBeGreaterThan(3);
  });

  it('leaves a region alone when nothing is wrong, and comes closer the more is', () => {
    expect(regionColor(picture, null, 0)).toBe(picture.ink);
    const away = [0.2, 0.5, 0.9].map((red) => apart(regionColor(picture, null, red), picture.defect));
    expect(away).toEqual([...away].sort((a, b) => b - a));
    expect(regionColor(picture, null, 5)).toEqual(regionColor(picture, null, 1));
  });
});
