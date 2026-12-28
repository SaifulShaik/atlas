import type { BrainDots } from './dots.ts';
import type { View } from './view.ts';

export type Rgb = [r: number, g: number, b: number];

/** Colours of the current theme, each part from 0 to 1. */
export interface Colors {
  light: boolean;
  ink: Rgb;
  paper: Rgb;
  accent: Rgb;
  /** What is wrong. */
  defect: Rgb;
  /** The eight area colours, then grey for notes without an area. */
  areas: Rgb[];
}

/** Everything a painter needs to know, apart from the view. Arrays have one entry (or x y z) for each item. */
export interface Picture {
  colors: Colors;
  /** For each region: r g b and how strongly its dots show. */
  regions: Float32Array;
  notes: {
    count: number;
    at: Float32Array;
    /** Place in `colors.areas`. */
    hue: Float32Array;
    /** Its form: 0 a square, 1 a frame, 2 a frame with a core, 3 a diamond in the red for defects. */
    form: Float32Array;
    /** Side of the square in CSS pixels. */
    size: Float32Array;
    /** 0 is hidden, 1 is normal. */
    level: Float32Array;
  };
  links: {
    count: number;
    from: Float32Array;
    to: Float32Array;
    /** 0 for a quiet link, 1 when it leaves the chosen note at `from`, -1 when it leaves it at `to`. */
    lit: Float32Array;
  };
  /** Place of the chosen note and of the note under the pointer, or -1. */
  chosen: number;
  hovered: number;
  /** How far the links of the chosen note have grown, from 0 to 1. */
  grown: number;
  /** How strongly quiet links show. */
  quiet: number;
  /** Bright marks that run along links: link, way from 0 to 1, strength. Four at most. */
  pulses: Float32Array;
  /** What a conversation does to the dots, see mood.ts. */
  mood: { look: Float32Array; rings: Float32Array };
  /** Something was just saved: the area that lights up, the line that draws to the note, and their colour. */
  landing: { region: number; light: number; color: Rgb; to: Float32Array; grown: number; line: number };
}

/** Draws the picture: with WebGL in scene.ts, or flat in flat.ts. */
export interface Painter {
  resize(width: number, height: number, ratio: number): void;
  /** Call after notes or links were added, moved or removed. */
  replace(picture: Picture): void;
  /** Call after only `level` or `lit` changed. */
  relight(picture: Picture): void;
  draw(view: View, picture: Picture): void;
  dispose(): void;
}

export type MakePainter = (canvas: HTMLCanvasElement, dots: BrainDots) => Painter;

/** Place of a mark in `notes.form`. */
export const FORMS = { note: 0, subscription: 1, soon: 2, defect: 3 };

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Colour of the dots of a region. `lit` is the colour of its area while it glows, `red` how much is wrong there, from 0 to 1. */
export function regionColor({ ink, defect, light }: Colors, lit: Rgb | null, red: number): Rgb {
  const base = lit ? mix(ink, lit, light ? 0.75 : 0.5) : ink;
  return red > 0 ? mix(base, defect, Math.min(1, red)) : base;
}

const parse = (context: CanvasRenderingContext2D, color: string): Rgb => {
  context.fillStyle = '#808080';
  context.fillStyle = color;
  const hex = Number.parseInt(String(context.fillStyle).slice(1), 16);
  return [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
};

/** Reads the colours of the theme that is on screen now. */
export function readColors(element: Element): Colors {
  const style = getComputedStyle(element);
  const context = document.createElement('canvas').getContext('2d')!;
  const color = (name: string): Rgb => parse(context, style.getPropertyValue(name).trim());
  const paper = color('--bg');
  return {
    light: paper[0] + paper[1] + paper[2] > 1.5,
    ink: color('--text'),
    paper,
    accent: color('--accent'),
    defect: color('--defect'),
    areas: [...Array.from({ length: 8 }, (_, i) => color(`--area-${i}`)), color('--area-none')],
  };
}
