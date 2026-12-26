import { brainstem, cerebellum, cerebrum, fold, FOLD, GAP, land, readFold, REGION_LIST, regionAt, type Point, type Surface } from './shape.ts';

/** Every dot of the brain. Dots of one thread follow each other. */
export interface BrainDots {
  count: number;
  /** x y z for each dot. */
  positions: Float32Array;
  /** Where the surface faces at each dot, folds included. */
  normals: Float32Array;
  /** 0 beside a groove, 1 on top of a fold. */
  rise: Float32Array;
  /** Place in REGION_LIST. */
  regions: Uint8Array;
}

const { abs, cos, floor, max, min, sin, sqrt } = Math;

/** Space between two threads, and between two dots of one thread. */
const GAP_BETWEEN = 0.0116;
const STEP = 0.0084;
/** Threads stay this far away from the middle of a groove. */
const GROOVE = 0.0132;
/** How far folds stand out. */
const RELIEF = 0.04;
/** Shorter threads would look like noise. */
const SHORTEST = 5;

/** One of the three forms, and how threads run over it. */
interface Part {
  surface: Surface;
  /** Fills `fold` for a point and the direction n the surface faces there. */
  read: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => void;
  /** Threads end where this is false, for example inside another part. */
  open: (x: number, y: number, z: number) => boolean;
  /** An ellipsoid around the part: threads start all over it. */
  around: [center: Point, radius: Point];
  starts: number;
  gap: number;
  step: number;
  groove: number;
}

/** Fills `fold` with threads that follow the lines where (a, b, c) does not change. */
function levelLines(a: number, b: number, c: number, nx: number, ny: number, nz: number, edge: number): void {
  const into = a * nx + b * ny + c * nz;
  const x = a - into * nx;
  const y = b - into * ny;
  const z = c - into * nz;
  const size = 1 / (sqrt(x * x + y * y + z * z) || 1);
  fold.ux = x * size;
  fold.uy = y * size;
  fold.uz = z * size;
  fold.tx = ny * fold.uz - nz * fold.uy;
  fold.ty = nz * fold.ux - nx * fold.uz;
  fold.tz = nx * fold.uy - ny * fold.ux;
  fold.edge = edge;
}

const outside = (surface: Surface, margin: number) => (x: number, y: number, z: number) => surface(x, y, z) > margin;
const clearOfCerebellum = outside(cerebellum, 0.004);
const clearOfStem = outside(brainstem, 0.004);
const clearOfCerebrum = outside(cerebrum, 0.003);

const half = (side: 1 | -1): Part => ({
  surface: cerebrum,
  read: readFold,
  // Nobody can look deep into the gap between the halves, so it stays empty and dark.
  open: (x, y, z) => x * side > GAP + 0.008 && (y > -0.1 || (clearOfCerebellum(x, y, z) && clearOfStem(x, y, z))),
  around: [
    [0.2 * side, 0.03, 0],
    [0.21, 0.31, 0.5],
  ],
  starts: 1400,
  gap: GAP_BETWEEN,
  step: STEP,
  groove: GROOVE,
});

const PARTS: Part[] = [
  half(1),
  half(-1),
  {
    surface: cerebellum,
    // Thin leaves that fan out from a line in front, a few to each band.
    read: (_x, y, z, nx, ny, nz) => {
      const up = y + 0.245;
      const away = sqrt(up * up + z * z);
      const band = Math.atan2(up, -z) / 0.125;
      levelLines(0, -z / away, up / away, nx, ny, nz, abs(band - Math.round(band)) * 0.125 * away);
    },
    open: (x, y, z) => clearOfCerebrum(x, y, z) && clearOfStem(x, y, z),
    around: [
      [0, -0.28, -0.27],
      [0.27, 0.12, 0.16],
    ],
    starts: 400,
    gap: 0.0102,
    step: 0.0074,
    groove: 0.0058,
  },
  {
    surface: brainstem,
    // Rings, tilted a little because the stem leans.
    read: (_x, _y, _z, nx, ny, nz) => levelLines(0, 0.97, 0.24, nx, ny, nz, 1),
    open: (x, y, z) => y > -0.59 && clearOfCerebrum(x, y, z) && clearOfCerebellum(x, y, z),
    around: [
      [0, -0.36, -0.06],
      [0.08, 0.25, 0.09],
    ],
    starts: 200,
    gap: 0.0112,
    step: 0.0092,
    groove: 0,
  },
];

const ROOM = 40_000;
/** Cells of the grid that finds nearby dots. */
const BITS = 7;
const MASK = (1 << BITS) - 1;

/** Lays dots in threads along the folds. The result is always the same. */
export function weaveDots(): BrainDots {
  const column = (): Float32Array => new Float32Array(ROOM);
  const [px, py, pz] = [column(), column(), column()];
  const [nx, ny, nz] = [column(), column(), column()];
  const [ux, uy, uz] = [column(), column(), column()];
  const edge = column();
  const thread = new Int32Array(ROOM);
  let count = 0;
  let threads = 0;

  const grid = new Int32Array(1 << (3 * BITS)).fill(-1);
  const nextInCell = new Int32Array(ROOM);
  const cell = (value: number): number => floor((value + 0.8) / GAP_BETWEEN) & MASK;
  const cellOf = (x: number, y: number, z: number): number => (cell(x) << (2 * BITS)) | (cell(y) << BITS) | cell(z);

  /** Is another dot closer than `r`? Dots of thread `own` only count when they come before dot `before`. */
  const crowded = (x: number, y: number, z: number, r: number, own = -1, before = 0): boolean => {
    const [cx, cy, cz] = [cell(x), cell(y), cell(z)];
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cy - 1; b <= cy + 1; b++) {
        for (let c = cz - 1; c <= cz + 1; c++) {
          let i = grid[((a & MASK) << (2 * BITS)) | ((b & MASK) << BITS) | (c & MASK)]!;
          for (; i >= 0; i = nextInCell[i]!) {
            if (thread[i] === own && i >= before) continue;
            const dx = px[i]! - x;
            const dy = py[i]! - y;
            const dz = pz[i]! - z;
            if (dx * dx + dy * dy + dz * dz < r * r) return true;
          }
        }
      }
    }
    return false;
  };

  // The point that is being placed, and where the surface faces there.
  let [x, y, z, mx, my, mz] = [0, 0, 0, 0, 0, 0];

  const settle = ({ surface, read }: Part): void => {
    const e = 0.0008;
    const d = surface(x, y, z);
    mx = surface(x + e, y, z) - d;
    my = surface(x, y + e, z) - d;
    mz = surface(x, y, z + e) - d;
    const size = 1 / (sqrt(mx * mx + my * my + mz * mz) || 1);
    mx *= size;
    my *= size;
    mz *= size;
    x -= d * mx;
    y -= d * my;
    z -= d * mz;
    read(x, y, z, mx, my, mz);
  };

  const add = (): void => {
    px[count] = x;
    py[count] = y;
    pz[count] = z;
    nx[count] = mx;
    ny[count] = my;
    nz[count] = mz;
    ux[count] = fold.ux;
    uy[count] = fold.uy;
    uz[count] = fold.uz;
    edge[count] = fold.edge;
    thread[count] = threads;
    const at = cellOf(x, y, z);
    nextInCell[count] = grid[at]!;
    grid[at] = count++;
  };

  const forget = (from: number): void => {
    while (count > from) {
      count--;
      grid[cellOf(px[count]!, py[count]!, pz[count]!)] = nextInCell[count]!;
    }
  };

  /** Draws one thread through the current point, first one way and then the other. */
  const draw = (part: Part): void => {
    const { gap, step, groove, open } = part;
    const first = count;
    const [sx, sy, sz] = [x, y, z];
    const [ox, oy, oz] = [fold.tx, fold.ty, fold.tz];
    threads++;
    add();
    for (let way = 1; way >= -1; way -= 2) {
      [x, y, z] = [sx, sy, sz];
      let tx = ox * way;
      let ty = oy * way;
      let tz = oz * way;
      let [bx, by, bz] = [tx, ty, tz];
      const from = count;
      for (let i = 0; i < 260 && count < ROOM; i++) {
        // Lean on the last two directions to look half a step ahead. That keeps curves round.
        const ax = 1.5 * tx - 0.5 * bx;
        const ay = 1.5 * ty - 0.5 * by;
        const az = 1.5 * tz - 0.5 * bz;
        const size = step / sqrt(ax * ax + ay * ay + az * az);
        x += ax * size;
        y += ay * size;
        z += az * size;
        settle(part);
        if (fold.edge < groove * 0.75 || !open(x, y, z) || crowded(x, y, z, gap * 0.74, threads)) break;
        const home = sqrt((x - sx) ** 2 + (y - sy) ** 2 + (z - sz) ** 2);
        if (i > 4 && home < step * 0.95) {
          way = -1; // The thread closed a ring, so there is no other way to go.
          break;
        }
        if (i > 6 && home > gap && crowded(x, y, z, gap * 0.74, threads, way > 0 ? count - 6 : min(from, count - 6))) break;
        const turn = fold.tx * tx + fold.ty * ty + fold.tz * tz;
        if (abs(turn) < 0.72) break;
        [bx, by, bz] = [tx, ty, tz];
        const sign = turn < 0 ? -1 : 1;
        tx = fold.tx * sign;
        ty = fold.ty * sign;
        tz = fold.tz * sign;
        add();
      }
    }
    if (count - first < SHORTEST) forget(first);
  };

  for (const part of PARTS) {
    const { around, starts, gap, groove, open, surface } = part;
    const [center, radius] = around;
    const from = count;
    // First along the grooves, so that every groove gets a clean edge.
    for (let i = 0; i < starts; i++) {
      const up = 1 - (2 * i + 1) / starts;
      const r = sqrt(1 - up * up);
      const turn = i * 2.399963;
      [x, y, z] = land(surface, [center[0] + radius[0] * r * cos(turn), center[1] + radius[1] * up, center[2] + radius[2] * r * sin(turn)]);
      settle(part);
      for (let j = 0; j < 2 && groove > 0; j++) {
        const move = max(-0.02, min(0.02, groove * 1.1 - fold.edge));
        x += fold.ux * move;
        y += fold.uy * move;
        z += fold.uz * move;
        settle(part);
      }
      if (groove > 0 && (fold.edge < groove * 0.9 || fold.edge > groove * 1.6)) continue;
      if (open(x, y, z) && !crowded(x, y, z, gap * 0.92)) draw(part);
    }
    // Then beside every thread, until the folds are full.
    for (let i = from; i < count; i++) {
      for (let side = -gap; side <= gap; side += 2 * gap) {
        x = px[i]! + ux[i]! * side;
        y = py[i]! + uy[i]! * side;
        z = pz[i]! + uz[i]! * side;
        if (crowded(x, y, z, gap * 0.9)) continue;
        settle(part);
        if (fold.edge >= groove && open(x, y, z) && !crowded(x, y, z, gap * 0.9)) draw(part);
      }
    }
  }

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const rise = new Float32Array(count);
  const regions = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const region = regionAt(px[i]!, py[i]!, pz[i]!);
    regions[i] = REGION_LIST.indexOf(region);
    const folded = region !== 'cerebellum' && region !== 'brainstem';
    // The stem fades out at its lower end.
    const up = folded ? min(1, (2 * edge[i]!) / FOLD) : min(1, max(0, (py[i]! + 0.6) / 0.16));
    rise[i] = up;
    // Round the folds: high on top, steep beside the groove.
    const height = folded ? RELIEF * (1 - (1 - up) ** 2) - 0.028 : 0;
    const slope = folded ? (3.2 * RELIEF * (1 - up)) / FOLD : 0;
    const nX = nx[i]! - ux[i]! * slope;
    const nY = ny[i]! - uy[i]! * slope;
    const nZ = nz[i]! - uz[i]! * slope;
    const size = 1 / sqrt(nX * nX + nY * nY + nZ * nZ);
    positions.set([px[i]! + nx[i]! * height, py[i]! + ny[i]! * height, pz[i]! + nz[i]! * height], i * 3);
    normals.set([nX * size, nY * size, nZ * size], i * 3);
  }
  return { count, positions, normals, rise, regions };
}
