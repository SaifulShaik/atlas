import type { Point } from './shape.ts';

/**
 * One smooth form around the brain: a box with very round sides, with a bulge toward the cerebellum.
 * Links follow it.
 */
export const HULL = {
  center: [0, 0.017, -0.018] as Point,
  radius: [0.415, 0.32, 0.5] as Point,
  round: 2.785,
  bulge: { to: [0, -0.79, -0.613] as Point, size: 0.12 },
};
/** How high a link rises over it: a little for near notes, more for far ones. */
export const LIFT = { near: 0.004, far: 0.03 };

/** The lower end of the stem. The line to something new begins here. */
export const STEM: Point = [0, -0.5, -0.1];

const { abs, acos, hypot, max, min, PI, sin } = Math;

/** How far the hull reaches from its centre in a direction of length 1. */
export function reach(x: number, y: number, z: number): number {
  const { radius, round, bulge } = HULL;
  const box = (abs(x / radius[0]) ** round + abs(y / radius[1]) ** round + abs(z / radius[2]) ** round) ** (-1 / round);
  return box + bulge.size * max(0, y * bulge.to[1] + z * bulge.to[2]) ** 6;
}

/** The direction `t` of the way from a to b, both of length 1. */
function between(a: Point, b: Point, angle: number, t: number): Point {
  const whole = sin(angle);
  const [p, q] = whole < 1e-3 ? [1 - t, t] : [sin((1 - t) * angle) / whole, sin(t * angle) / whole];
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}

/** Direction and distance from the centre of the hull. */
function split([x, y, z]: Point): [Point, number] {
  const { center } = HULL;
  const size = hypot(x - center[0], y - center[1], z - center[2]) || 1;
  return [[(x - center[0]) / size, (y - center[1]) / size, (z - center[2]) / size], size];
}

const angleOf = (a: Point, b: Point): number => acos(max(-1, min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

/**
 * A point on the link between two notes, for t from 0 to 1. Links leave the surface a little and bend
 * around the brain. The shader in scene.ts does the same.
 */
export function alongLink(from: Point, to: Point, t: number): Point {
  const [a, ra] = split(from);
  const [b, rb] = split(to);
  // Notes on opposite sides have no shortest way, so the middle leans to the top.
  const lean = max(0, -0.9 - (a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 4;
  const [mx, my, mz] = [a[0] + b[0], a[1] + b[1] + lean, a[2] + b[2]];
  const size = hypot(mx, my, mz) || 1;
  const m: Point = [mx / size, my / size, mz / size];
  const [first, second] = [angleOf(a, m), angleOf(m, b)];
  const [x, y, z] = t < 0.5 ? between(a, m, first, t * 2) : between(m, b, second, t * 2 - 1);
  const rise = LIFT.near + (LIFT.far * (first + second)) / PI;
  // Near its ends the link comes down, or up, from the hull to the notes.
  const r = reach(x, y, z) + (ra - reach(...a)) * (1 - t) ** 3 + (rb - reach(...b)) * t ** 3 + rise * sin(PI * t);
  return [x * r + HULL.center[0], y * r + HULL.center[1], z * r + HULL.center[2]];
}
