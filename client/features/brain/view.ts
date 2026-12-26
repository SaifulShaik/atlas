import type { Point } from './shape.ts';

/**
 * Simple forms that fill the brain: centre x y z, radius x y z. They decide what hides what.
 * The numbers were fitted to the real surface, seen from 40 sides.
 */
export const BODY: [cx: number, cy: number, cz: number, rx: number, ry: number, rz: number][] = [
  [0, 0.155, -0.04, 0.378, 0.162, 0.313],
  [0, 0.051, 0.209, 0.355, 0.225, 0.261],
  [0, 0.002, -0.322, 0.336, 0.18, 0.153],
  [0.212, -0.159, 0.029, 0.157, 0.081, 0.299],
  [-0.212, -0.159, 0.029, 0.157, 0.081, 0.299],
  [0.168, -0.083, -0.185, 0.201, 0.151, 0.296],
  [-0.168, -0.083, -0.185, 0.201, 0.151, 0.296],
  [0.264, -0.173, 0.043, 0.094, 0.069, 0.2],
  [-0.264, -0.173, 0.043, 0.094, 0.069, 0.2],
  [0.094, -0.283, -0.28, 0.163, 0.088, 0.131],
  [-0.094, -0.283, -0.28, 0.163, 0.088, 0.131],
  [0, -0.196, -0.035, 0.09, 0.239, 0.056],
];
/** How fast things fade behind the brain. */
export const FOG = 9.4;
/** Marks and links look past what is this close to them, or they would hide themselves. */
export const SKIP = 0.03;

/** The point the brain turns around, and the distance of the eye. */
export const CENTER: Point = [0, -0.1, 0];
export const EYE_DISTANCE = 3.2;
/** Height of the light above and in front of the brain, as seen on screen. */
const LIGHT: Point = [-0.4, 0.74, 0.54];

export const MIN_PITCH = -0.62;
export const MAX_PITCH = 1.35;
export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 5;

const { cos, exp, max, min, sin, sqrt } = Math;

export const clamp = (value: number, low: number, high: number): number => max(low, min(high, value));

/** The first view: from behind at the left, where both halves, the folds and the cerebellum show. */
export const HOME = { yaw: -2.38, pitch: 0.3 };

/** How the brain is turned and where it stands on the canvas. */
export class View {
  /** Turn around the upright axis. 0 looks at the front, -90 degrees at the left side. */
  yaw = HOME.yaw;
  /** Tilt. Above 0 shows more of the top. */
  pitch = HOME.pitch;
  zoom = 1;
  width = 1;
  height = 1;
  /** CSS pixels for a length of 1, which is one brain. */
  scale = 1;
  /** Eye and light seen from the brain. */
  readonly eye: Point = [0, 0, 1];
  readonly light: Point = [0, 0, 1];
  /** Column-major matrix from brain to clip space. */
  readonly matrix = new Float32Array(16);
  /** Result of the last project(). `depth` is 1 in the middle and grows toward the viewer. */
  readonly at = { x: 0, y: 0, depth: 1 };

  resize(width: number, height: number): void {
    this.width = max(1, width);
    this.height = max(1, height);
  }

  /** Works out everything that follows from the turn, the zoom and the space there is: its middle and its size. */
  update(middleX = this.width / 2, middleY = this.height / 2, freeWidth = this.width, freeHeight = this.height): void {
    const { width, height, matrix } = this;
    // The brain with its stem is about as high as it is long.
    this.scale = min(freeWidth * 0.86, freeHeight * 0.8) * this.zoom;
    const [cy, sy, cp, sp] = [cos(this.yaw), sin(this.yaw), cos(this.pitch), sin(this.pitch)];
    this.toBrain(0, 0, EYE_DISTANCE, this.eye);
    for (let i = 0; i < 3; i++) this.eye[i]! += CENTER[i]!;
    this.toBrain(...LIGHT, this.light);

    // Rows of the turn: right, up, toward the eye.
    const right = [cy, 0, sy];
    const up = [sp * sy, cp, -sp * cy];
    const near = [-cp * sy, sp, cp * cy];
    const focal = this.scale * EYE_DISTANCE;
    const stepX = (2 * focal) / width;
    const stepY = (2 * focal) / height;
    const clipX = (2 * middleX) / width - 1;
    const clipY = 1 - (2 * middleY) / height;
    for (let axis = 0; axis < 3; axis++) {
      matrix[axis * 4] = right[axis]! * stepX - near[axis]! * clipX;
      matrix[axis * 4 + 1] = up[axis]! * stepY - near[axis]! * clipY;
      matrix[axis * 4 + 2] = 0;
      matrix[axis * 4 + 3] = -near[axis]!;
    }
    const at = (row: number): number => -(matrix[row]! * CENTER[0] + matrix[4 + row]! * CENTER[1] + matrix[8 + row]! * CENTER[2]);
    matrix[12] = at(0) + clipX * EYE_DISTANCE;
    matrix[13] = at(1) + clipY * EYE_DISTANCE;
    matrix[14] = 0;
    matrix[15] = at(3) + EYE_DISTANCE;
  }

  /** Turns a direction on screen into a direction in the brain. */
  private toBrain(x: number, y: number, z: number, out: Point): void {
    const [cy, sy, cp, sp] = [cos(this.yaw), sin(this.yaw), cos(this.pitch), sin(this.pitch)];
    const back = cp * z - sp * y;
    out[0] = cy * x - sy * back;
    out[1] = cp * y + sp * z;
    out[2] = sy * x + cy * back;
  }

  /** Where a point of the brain is on the canvas, in CSS pixels. Read the answer from `at`. */
  project(x: number, y: number, z: number): void {
    const { matrix: m, at } = this;
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    at.x = (((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w + 1) * this.width) / 2;
    at.y = ((1 - (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) * this.height) / 2;
    at.depth = EYE_DISTANCE / w;
  }

  /** How well a point can be seen: 1 in front, near 0 behind the brain. */
  clarity(x: number, y: number, z: number, skip = SKIP): number {
    return exp(-FOG * matter(x, y, z, this.eye, skip));
  }
}

/** Length of the way from a point to the eye that runs inside the brain, without the first `skip`. */
export function matter(x: number, y: number, z: number, eye: Point, skip: number): number {
  let dx = eye[0] - x;
  let dy = eye[1] - y;
  let dz = eye[2] - z;
  const size = 1 / sqrt(dx * dx + dy * dy + dz * dz);
  dx *= size;
  dy *= size;
  dz *= size;
  let sum = 0;
  for (const [cx, cy, cz, rx, ry, rz] of BODY) {
    const [px, py, pz] = [(x - cx) / rx, (y - cy) / ry, (z - cz) / rz];
    const [qx, qy, qz] = [dx / rx, dy / ry, dz / rz];
    const a = qx * qx + qy * qy + qz * qz;
    const b = px * qx + py * qy + pz * qz;
    const d = b * b - a * (px * px + py * py + pz * pz - 1);
    if (d <= 0) continue;
    const root = sqrt(d);
    sum += max(skip, (root - b) / a) - max(skip, (-b - root) / a);
  }
  return sum;
}

/** Turn and tilt that bring a direction to face the viewer. The tilt stays inside comfortable limits. */
export function facing([x, y, z]: Point): { yaw: number; pitch: number } {
  return { yaw: -Math.atan2(x, z), pitch: clamp(Math.atan2(y, Math.hypot(x, z)), -0.3, 0.6) };
}

/** The same angle, written so that the way from `from` is the shortest one. */
export const nearestTurn = (from: number, to: number): number => from + Math.atan2(sin(to - from), cos(to - from));

/** Radius of a dot in CSS pixels. Dots grow slower than the brain, so a small one stays clear and a big one stays fine. */
export const dotRadius = (scale: number): number => 0.98 * (scale / 675) ** 0.62;

/** How much smaller marks are on a small brain. Closer up they keep their size. */
export const markSize = (scale: number): number => clamp((scale / 675) ** 0.55, 0.5, 1.15);
