import type { BrainRegion } from '../../../shared/types.ts';

/**
 * The form of the brain as plain numbers. There is no 3D library here, so it runs in a worker and in tests.
 *
 * The brain is about 1 long. x points to its left, y up and z to the front.
 * A surface is a function that gives the distance to it: below zero inside, above zero outside.
 */
export type Surface = (x: number, y: number, z: number) => number;
export type Point = [x: number, y: number, z: number];

const { abs, atan2, cos, exp, hypot, max, min, PI, sin, sqrt } = Math;

function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const a = x / rx;
  const b = y / ry;
  const c = z / rz;
  const near = sqrt(a * a + b * b + c * c);
  const slope = sqrt((a * a) / (rx * rx) + (b * b) / (ry * ry) + (c * c) / (rz * rz));
  return slope > 1e-9 ? (near * (near - 1)) / slope : -min(rx, ry, rz);
}

/** Joins two forms. A bigger `soft` fills the crease between them more. */
function join(a: number, b: number, soft: number): number {
  const h = max(soft - abs(a - b), 0) / soft;
  return min(a, b) - h * h * soft * 0.25;
}

const cut = (a: number, b: number, soft: number): number => -join(-a, -b, soft);

/** Half of the gap between the two halves. */
export const GAP = 0.014;

/** Both halves of the cerebrum, without their folds. */
export const cerebrum: Surface = (side, y, z) => {
  const x = abs(side);
  const middle = ellipsoid(x - 0.142, y - 0.06, z + 0.05, 0.258, 0.285, 0.36);
  const frontal = ellipsoid(x - 0.128, y - 0.045, z - 0.2, 0.222, 0.245, 0.293);
  const occipital = ellipsoid(x - 0.12, y + 0.02, z + 0.3, 0.19, 0.205, 0.2);
  // The temporal lobe rises toward the back, and its front end leans to the middle.
  const up = y + 0.15;
  const front = z + 0.01;
  const lean = (front > 0 ? 0.95 : 0.2) * front * front;
  const temporal = ellipsoid(x - 0.262 + lean, 0.978 * up + 0.208 * front, 0.978 * front - 0.208 * up, 0.132, 0.125, 0.325);
  const base = ellipsoid(x - 0.2, y + 0.1, z + 0.19, 0.165, 0.13, 0.25);
  // The crease above the temporal lobe is sharp in front and fades out behind.
  const crease = 0.024 + 0.13 * min(1, max(0, (-0.06 - z) / 0.2));
  const lobes = join(join(join(middle, frontal, 0.09), occipital, 0.1), join(temporal, base, 0.06), crease);
  return cut(cut(lobes, GAP - x, 0.055), -0.275 - y, 0.05);
};

export const cerebellum: Surface = (x, y, z) =>
  join(ellipsoid(abs(x) - 0.112, y + 0.285, z + 0.28, 0.165, 0.112, 0.155), ellipsoid(x, y + 0.27, z + 0.265, 0.075, 0.1, 0.135), 0.03);

const STEM_TOP = -0.14;
const STEM_LENGTH = 0.46;

export const brainstem: Surface = (x, y, z) => {
  const t = min(1, max(0, (STEM_TOP - y) / STEM_LENGTH));
  const pons = exp(-(((t - 0.3) / 0.15) ** 2));
  const radius = 0.062 + 0.026 * pons - 0.026 * t;
  const down = y - STEM_TOP + STEM_LENGTH * t;
  const front = z + 0.02 + 0.13 * t * t - 0.012 * pons;
  return sqrt(0.9 * x * x + down * down + front * front) - radius;
};

/** Puts a point on a surface by walking straight to it. */
export function land(surface: Surface, [x, y, z]: Point): Point {
  for (let i = 0; i < 6; i++) {
    const e = 0.001;
    const d = surface(x, y, z);
    const a = surface(x + e, y, z) - d;
    const b = surface(x, y + e, z) - d;
    const c = surface(x, y, z + e) - d;
    const size = d / (hypot(a, b, c) || 1);
    x -= a * size;
    y -= b * size;
    z -= c * size;
  }
  return [x, y, z];
}

/* ---------- Regions ---------- */

/** Dots store their region as a place in this list. */
export const REGION_LIST: BrainRegion[] = [
  'frontal-left',
  'frontal-right',
  'parietal-left',
  'parietal-right',
  'temporal-left',
  'temporal-right',
  'occipital-left',
  'occipital-right',
  'cerebellum',
  'brainstem',
];

/** The region a point on the surface belongs to. */
export function regionAt(x: number, y: number, z: number): BrainRegion {
  const small = cerebellum(x, y, z);
  const stem = brainstem(x, y, z);
  if (min(small, stem) < cerebrum(x, y, z)) return stem < small ? 'brainstem' : 'cerebellum';
  const side = x >= 0 ? 'left' : 'right';
  if (z < -0.295 - 0.17 * y) return `occipital-${side}`;
  // The lateral groove climbs to the back. Behind its end the border runs on almost level.
  const lateral = z > -0.1 ? -0.012 - 0.4 * z : 0.028 + 0.12 * (z + 0.1);
  if (y < lateral && z < 0.29) return `temporal-${side}`;
  // The central groove starts at the gap on top and comes down and forward.
  return z > 0.068 - 0.38 * (y - 0.02) ? `frontal-${side}` : `parietal-${side}`;
}

/* ---------- Folds ---------- */

/** From one groove to the next. */
export const FOLD = 0.088;

/**
 * Grooves every brain has, drawn on the left half. Folds run along them, the way they do in real life.
 * `reach` is how far the folds beside it follow.
 */
const NAMED: { line: Point[]; reach: number }[] = [
  // Central: between the frontal and the parietal lobe.
  { line: [[0.03, 0.34, -0.085], [0.16, 0.33, -0.05], [0.28, 0.25, -0.03], [0.35, 0.16, 0.01], [0.385, 0.08, 0.025], [0.39, 0.02, 0.06]], reach: 1.35 },
  // Lateral: above the temporal lobe.
  { line: [[0.2, -0.13, 0.28], [0.3, -0.09, 0.2], [0.36, -0.05, 0.12], [0.39, -0.01, 0], [0.39, 0.035, -0.1], [0.36, 0.11, -0.17]], reach: 1.05 },
  // Two along the temporal lobe.
  { line: [[0.28, -0.2, 0.2], [0.37, -0.145, 0.08], [0.39, -0.095, -0.06], [0.37, -0.04, -0.19], [0.32, 0.03, -0.29]], reach: 0.9 },
  { line: [[0.33, -0.25, 0.08], [0.35, -0.21, -0.05], [0.34, -0.16, -0.2], [0.27, -0.12, -0.33]], reach: 0.8 },
  // Two along the frontal lobe.
  { line: [[0.12, 0.33, 0.04], [0.12, 0.29, 0.18], [0.11, 0.22, 0.31], [0.1, 0.12, 0.42]], reach: 0.9 },
  { line: [[0.33, 0.14, 0.12], [0.29, 0.13, 0.22], [0.23, 0.1, 0.33], [0.17, 0.05, 0.42]], reach: 0.9 },
  // Through the parietal lobe, and the one that ends it on top.
  { line: [[0.33, 0.18, -0.12], [0.24, 0.25, -0.2], [0.16, 0.24, -0.31], [0.12, 0.17, -0.4]], reach: 0.9 },
  { line: [[0.02, 0.25, -0.31], [0.08, 0.24, -0.33], [0.14, 0.2, -0.36]], reach: 0.6 },
  // Around the occipital lobe.
  { line: [[0.24, 0.03, -0.36], [0.16, 0, -0.45], [0.06, -0.01, -0.495]], reach: 0.8 },
];

interface Groove {
  /** Seven numbers for each piece: start x y z, direction x y z, length squared. */
  pieces: Float64Array;
  /** Squared, like `limit`. */
  reach: number;
  center: Point;
  /** Beyond this distance from the centre the groove does not matter. */
  limit: number;
}

const grooves: Groove[] = NAMED.map(({ line, reach }) => {
  const points = line.flatMap((a, i) => {
    const b = line[i + 1];
    return b ? [land(cerebrum, a), land(cerebrum, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])] : [land(cerebrum, a)];
  });
  const pieces = points.slice(1).flatMap((b, i) => {
    const a = points[i]!;
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return [...a, x, y, z, x * x + y * y + z * z];
  });
  const mean = (axis: 0 | 1 | 2): number => points.reduce((sum, point) => sum + point[axis], 0) / points.length;
  const center: Point = [mean(0), mean(1), mean(2)];
  const wide = reach * FOLD * 1.15;
  const radius = max(...points.map((p) => hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2])));
  return { pieces: new Float64Array(pieces), reach: wide * wide, center, limit: (radius + 2.1 * wide) ** 2 };
});

/** Small, fast, repeatable random numbers from 0 to 1. */
export function randomNumbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Between the named grooves the folds come from waves of one length in many directions.
 * Together they make a labyrinth. Five numbers for each wave: direction x y z, phase on the left, phase on the right.
 */
const WAVES = 28;
const WAVE_NUMBER = (PI * Math.SQRT2 * 0.95) / FOLD;
const waves = new Float64Array(WAVES * 5);
const next = randomNumbers(11);
for (let i = 0; i < WAVES; i++) {
  const y = (i + 0.5) / WAVES;
  const turn = i * 2.399963 + next() * 0.5;
  const r = sqrt(1 - y * y);
  waves.set([r * cos(turn), y, r * sin(turn), next() * 2 * PI, next() * 2 * PI], i * 5);
}

/** How far space is bent before the folds are read, in long and in short waves. */
const BEND = 0.017;
const WIGGLE = 0.01;

/** What readFold() found. One shared object, because it is asked tens of thousands of times. */
export const fold = {
  /** Distance to the nearest groove, at most half a fold. */
  edge: 0,
  /** Direction along the fold. */
  tx: 0,
  ty: 0,
  tz: 0,
  /** Direction across the fold, uphill. */
  ux: 0,
  uy: 0,
  uz: 0,
};

/** Reads the folds at a point of the cerebrum. `n` is the direction the surface faces there. */
export function readFold(side: number, y0: number, z0: number, nSide: number, ny: number, nz: number): void {
  const mirror = side < 0 ? -1 : 1;
  const x0 = side * mirror;
  const nx = nSide * mirror;
  const phase = mirror < 0 ? 4 : 3;
  const shift = mirror < 0 ? 2.1 : 0;

  // Bend space a little, so nothing runs straight and the two halves differ.
  const a1 = 17 * y0 + 12 * z0 + shift;
  const a2 = 34 * z0 - 15 * y0 + 2 * shift;
  const b1 = 16 * z0 - 13 * x0 + 1.7 + shift;
  const b2 = 33 * x0 + 21 * z0 + shift;
  const c1 = 19 * x0 + 15 * y0 + 4.1 + shift;
  const c2 = 36 * y0 - 17 * x0 + 3 * shift;
  const x = x0 + BEND * sin(a1) + WIGGLE * sin(a2);
  const y = y0 + BEND * sin(b1) + WIGGLE * sin(b2);
  const z = z0 + BEND * sin(c1) + WIGGLE * sin(c2);
  // How much each axis moves when another one changes.
  const xy = 17 * BEND * cos(a1) - 15 * WIGGLE * cos(a2);
  const xz = 12 * BEND * cos(a1) + 34 * WIGGLE * cos(a2);
  const yx = -13 * BEND * cos(b1) + 33 * WIGGLE * cos(b2);
  const yz = 16 * BEND * cos(b1) + 21 * WIGGLE * cos(b2);
  const zx = 19 * BEND * cos(c1) - 17 * WIGGLE * cos(c2);
  const zy = 15 * BEND * cos(c1) + 36 * WIGGLE * cos(c2);

  // Two directions in the surface, e and f. In bent space they are d and g.
  const flat = abs(ny) < 0.8;
  const r = 1 / sqrt(nz * nz + (flat ? nx * nx : ny * ny));
  const ex = flat ? nz * r : 0;
  const ey = flat ? 0 : nz * r;
  const ez = flat ? -nx * r : -ny * r;
  const fx = ny * ez - nz * ey;
  const fy = nz * ex - nx * ez;
  const fz = nx * ey - ny * ex;
  const dx = ex + xy * ey + xz * ez;
  const dy = yx * ex + ey + yz * ez;
  const dz = zx * ex + zy * ey + ez;
  const gx = fx + xy * fy + xz * fz;
  const gy = yx * fx + fy + yz * fz;
  const gz = zx * fx + zy * fy + fz;

  // Height, slope (s) and curvature (h) of the labyrinth along e and f.
  let height = 0;
  let s1 = 0;
  let s2 = 0;
  let h11 = 0;
  let h12 = 0;
  let h22 = 0;
  let power = 0;
  for (let i = 0; i < waves.length; i += 5) {
    const a = waves[i]!;
    const b = waves[i + 1]!;
    const c = waves[i + 2]!;
    // A wave that runs straight into the surface would only make blobs.
    const into = a * nx + b * ny + c * nz;
    const flatness = 1 - into * into;
    const weight = flatness * flatness * flatness * flatness;
    if (weight < 0.03) continue;
    const angle = WAVE_NUMBER * (a * x + b * y + c * z) + waves[i + phase]!;
    const rise = weight * cos(angle);
    const tilt = -weight * sin(angle);
    const u = a * dx + b * dy + c * dz;
    const v = a * gx + b * gy + c * gz;
    height += rise;
    s1 += tilt * u;
    s2 += tilt * v;
    h11 -= rise * u * u;
    h12 -= rise * u * v;
    h22 -= rise * v * v;
    power += weight * weight;
  }

  // Each named groove pushes the labyrinth aside and lays stripes along itself.
  const unit = PI / FOLD / WAVE_NUMBER;
  let keep = 1;
  let own = 0;
  let o1 = 0;
  let o2 = 0;
  let o11 = 0;
  let o12 = 0;
  let o22 = 0;
  for (const { pieces, reach, center, limit } of grooves) {
    const mx = x - center[0];
    const my = y - center[1];
    const mz = z - center[2];
    if (mx * mx + my * my + mz * mz > limit) continue;
    let best = Infinity;
    let past = 0;
    let at = 0;
    for (let i = 0; i < pieces.length; i += 7) {
      const px = pieces[i + 3]!;
      const py = pieces[i + 4]!;
      const pz = pieces[i + 5]!;
      const length = pieces[i + 6]!;
      const rx = x - pieces[i]!;
      const ry = y - pieces[i + 1]!;
      const rz = z - pieces[i + 2]!;
      const along = (rx * px + ry * py + rz * pz) / length;
      const t = along < 0 ? 0 : along > 1 ? 1 : along;
      const qx = rx - px * t;
      const qy = ry - py * t;
      const qz = rz - pz * t;
      const distance = qx * qx + qy * qy + qz * qz;
      if (distance >= best) continue;
      best = distance;
      past = (along - t) * (along - t) * length;
      at = i;
    }
    const near = exp(-(best + 2 * past) / reach);
    if (near < 0.012) continue;
    const px = pieces[at + 3]!;
    const py = pieces[at + 4]!;
    const pz = pieces[at + 5]!;
    let sx = ny * pz - nz * py;
    let sy = nz * px - nx * pz;
    let sz = nx * py - ny * px;
    const size = 1 / (sqrt(sx * sx + sy * sy + sz * sz) || 1);
    sx *= size;
    sy *= size;
    sz *= size;
    const beside = (x - pieces[at]!) * sx + (y - pieces[at + 1]!) * sy + (z - pieces[at + 2]!) * sz;
    const u = sx * dx + sy * dy + sz * dz;
    const v = sx * gx + sy * gy + sz * gz;
    const angle = (PI * beside) / FOLD;
    const rise = 1.3 * near * sin(angle);
    const tilt = 1.3 * near * cos(angle) * unit;
    const bend = rise * unit * unit;
    own += rise;
    o1 += tilt * u;
    o2 += tilt * v;
    o11 -= bend * u * u;
    o12 -= bend * u * v;
    o22 -= bend * v * v;
    keep *= 1 - near;
  }
  const share = keep / sqrt(power / 2);
  height = height * share + own;
  s1 = s1 * share + o1;
  s2 = s2 * share + o2;
  h11 = h11 * share + o11;
  h12 = h12 * share + o12;
  h22 = h22 * share + o22;

  // Slope squared minus height times curvature points across the fold, also on top of it, where the slope is zero.
  const across = 0.5 * atan2(2 * (s1 * s2 - height * h12), s1 * s1 - height * h11 - (s2 * s2 - height * h22));
  const c = cos(across);
  const s = sin(across);
  const uphill = (s1 * c + s2 * s) * height < 0 ? -1 : 1;
  fold.edge = (atan2(abs(height), sqrt(s1 * s1 + s2 * s2) / unit) / PI) * FOLD;
  fold.ux = (c * ex + s * fx) * uphill * mirror;
  fold.uy = (c * ey + s * fy) * uphill;
  fold.uz = (c * ez + s * fz) * uphill;
  fold.tx = (c * fx - s * ex) * mirror;
  fold.ty = c * fy - s * ey;
  fold.tz = c * fz - s * ez;
}
