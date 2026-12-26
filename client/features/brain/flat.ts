import type { BrainDots } from './dots.ts';
import { alongLink } from './links.ts';
import { FORMS, type MakePainter, type Picture, type Rgb } from './picture.ts';
import type { Point } from './shape.ts';
import { dotRadius, markSize, type View } from './view.ts';

const css = ([r, g, b]: Rgb, alpha = 1): string => `rgb(${r * 255} ${g * 255} ${b * 255} / ${alpha})`;

/** Dots are drawn in this many steps of strength, because changing the colour for each one would be slow. */
const STEPS = 10;

/** Draws the dots without WebGL. `every` leaves some out, for small pictures. */
export function drawDots(context: CanvasRenderingContext2D, view: View, dots: BrainDots, { colors, regions }: Pick<Picture, 'colors' | 'regions'>, every = 1): void {
  const size = 1.75 * dotRadius(view.scale);
  // One set of steps for each colour. Most of the time every region has the colour of the ink.
  const paths = new Map<string, Path2D[]>();
  const stepsOf = Array.from({ length: regions.length / 4 }, (_, region) => {
    const color = regions.subarray(region * 4, region * 4 + 3).join(' ');
    const steps = paths.get(color) ?? Array.from({ length: STEPS }, () => new Path2D());
    paths.set(color, steps);
    return steps;
  });
  const { positions, normals, rise } = dots;
  const { eye, light, at } = view;
  for (let i = 0; i < dots.count; i += every) {
    const [x, y, z] = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
    const [nx, ny, nz] = [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!];
    const [ex, ey, ez] = [eye[0] - x, eye[1] - y, eye[2] - z];
    const face = (nx * ex + ny * ey + nz * ez) / Math.hypot(ex, ey, ez);
    if (face < -0.1) continue;
    const seen = view.clarity(x + nx * 0.02, y + ny * 0.02, z + nz * 0.02, 0);
    const lit = Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
    const rim = (1 - Math.abs(face)) ** 2.2 * (dots.regions[i]! > 7 ? 0.25 : 1);
    const tone = colors.light ? 0.5 + 0.42 * (1 - lit) + 0.4 * rim : 0.62 + 0.6 * lit + 0.6 * rim;
    const step = Math.round(Math.min(1, tone * (0.42 + 0.58 * rise[i]!) * seen * regions[dots.regions[i]! * 4 + 3]!) * STEPS);
    if (!step) continue;
    view.project(x, y, z);
    stepsOf[dots.regions[i]!]![step - 1]!.rect(at.x - size / 2, at.y - size / 2, size, size);
  }
  for (const [color, steps] of paths) {
    const [r = 0, g = 0, b = 0] = color.split(' ').map(Number);
    steps.forEach((path, i) => {
      context.fillStyle = css([r, g, b], (i + 1) / STEPS);
      context.fill(path);
    });
  }
}

/** Draws one link. `alpha` is its strength in plain sight. */
export function drawLink(context: CanvasRenderingContext2D, view: View, from: Point, to: Point, color: Rgb, alpha: number): void {
  let hidden = 0;
  context.beginPath();
  for (let i = 0; i <= 16; i++) {
    const p = alongLink(from, to, i / 16);
    view.project(...p);
    if (i) context.lineTo(view.at.x, view.at.y);
    else context.moveTo(view.at.x, view.at.y);
    hidden += (1 - view.clarity(...p)) / 17;
  }
  context.strokeStyle = css(color, alpha * (1 - 0.66 * hidden));
  context.stroke();
}

const pointAt = (list: Float32Array, i: number): Point => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!];

/** Draws one note as a square with a thin edge in the colour of the page. */
export function drawMark(context: CanvasRenderingContext2D, view: View, at: Point, size: number, color: Rgb, paper: Rgb, alpha = 1, form = FORMS.note): void {
  view.project(...at);
  const { x, y } = view.at;
  context.globalAlpha = alpha;
  if (form === FORMS.defect) {
    const reach = size * Math.SQRT1_2;
    for (const [fill, r] of [[paper, reach + 1.5], [color, reach]] as const) {
      context.fillStyle = css(fill);
      context.fill(new Path2D(`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`));
    }
    context.globalAlpha = 1;
    return;
  }
  context.fillStyle = css(paper);
  context.fillRect(x - size / 2 - 1, y - size / 2 - 1, size + 2, size + 2);
  context.fillStyle = css(color);
  context.fillRect(x - size / 2, y - size / 2, size, size);
  if (form !== FORMS.note) {
    context.fillStyle = css(paper);
    context.fillRect(x - size / 2 + 1.5, y - size / 2 + 1.5, size - 3, size - 3);
    context.fillStyle = css(color);
    if (form === FORMS.soon) context.fillRect(x - size / 2 + 3, y - size / 2 + 3, size - 6, size - 6);
  }
  context.globalAlpha = 1;
}

/** Draws the brain on a plain canvas, for computers without WebGL. */
export const makeFlat: MakePainter = (canvas, dots) => {
  const context = canvas.getContext('2d')!;
  let scale = 1;
  return {
    resize(width, height, ratio) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      scale = ratio;
    },
    replace() {},
    relight() {},
    draw(view, picture) {
      const { colors, notes, links, chosen, hovered } = picture;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, view.width, view.height);
      drawDots(context, view, dots, picture);
      const share = markSize(view.scale);
      for (let i = 0; i < links.count; i++) {
        const lit = links.lit[i] !== 0;
        if (!lit && picture.quiet < 0.01) continue;
        context.lineWidth = lit ? 1.4 : 1;
        drawLink(context, view, pointAt(links.from, i), pointAt(links.to, i), lit ? colors.accent : colors.ink, lit ? 0.8 : picture.quiet);
      }
      for (let i = 0; i < notes.count; i++) {
        const at = pointAt(notes.at, i);
        const alpha = Math.min(1, notes.level[i]!) * Math.max(notes.level[i]! - 1, view.clarity(...at));
        if (alpha > 0.05 && i !== chosen) drawMark(context, view, at, notes.size[i]! * share, i === hovered ? colors.ink : notes.form[i] === FORMS.defect ? colors.defect : colors.areas[notes.hue[i]!]!, colors.paper, alpha, notes.form[i]);
      }
      if (chosen >= 0) drawMark(context, view, pointAt(notes.at, chosen), 9, colors.accent, colors.paper);
    },
    dispose() {},
  };
};
