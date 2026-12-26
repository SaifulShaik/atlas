/**
 * A small maker of QR codes, enough for a web address: bytes only, error correction M, versions 2 to 6 (up to 106 bytes).
 * It is here because the code holds a secret, and this is less to trust than a package.
 */

/** Bytes for error correction in each block, and the number of blocks, all of the same size. */
const VERSIONS: Record<number, { ec: number; blocks: number; bytes: number }> = {
  2: { ec: 16, blocks: 1, bytes: 44 },
  3: { ec: 26, blocks: 1, bytes: 70 },
  4: { ec: 18, blocks: 2, bytes: 100 },
  5: { ec: 24, blocks: 2, bytes: 134 },
  6: { ec: 16, blocks: 4, bytes: 172 },
};

/** Powers of 2 in the field that QR codes count in, and the way back. */
const POWER = new Uint8Array(255);
const LOG = new Uint8Array(256);
for (let i = 0, value = 1; i < 255; i++) {
  POWER[i] = value;
  LOG[value] = i;
  value = (value << 1) ^ (value & 128 ? 0x11d : 0);
}
const times = (a: number, b: number): number => (a && b ? POWER[(LOG[a]! + LOG[b]!) % 255]! : 0);

/** Reed-Solomon: the bytes that let a phone repair what it could not see. */
function repairBytes(data: Uint8Array, count: number): Uint8Array {
  let divisor = [1];
  for (let i = 0; i < count; i++) {
    const next = [...divisor, 0];
    divisor.forEach((value, at) => (next[at + 1]! ^= times(value, POWER[i]!)));
    divisor = next;
  }
  const rest = new Uint8Array(count);
  for (const byte of data) {
    const lead = byte ^ rest[0]!;
    rest.copyWithin(0, 1);
    rest[count - 1] = 0;
    for (let i = 0; i < count; i++) rest[i]! ^= times(divisor[i + 1]!, lead);
  }
  return rest;
}

/** All bytes in the order they are drawn: the blocks take turns. */
function toBytes(text: string): { version: number; bytes: Uint8Array } {
  const data = new TextEncoder().encode(text);
  const version = Object.keys(VERSIONS).map(Number).find((one) => data.length + 2 <= VERSIONS[one]!.bytes - VERSIONS[one]!.ec * VERSIONS[one]!.blocks);
  if (!version) throw new Error('That is too long for a QR code.');
  const { ec, blocks, bytes } = VERSIONS[version]!;
  const room = bytes - ec * blocks;
  // Four bits that say "bytes", eight bits for how many, the bytes, and four empty bits: everything sits half a byte off.
  const full = new Uint8Array(room);
  const half = [0x4, data.length >> 4, data.length & 15, ...Array.from(data, (byte) => [byte >> 4, byte & 15]).flat(), 0];
  for (let i = 0; i < room; i++) full[i] = i * 2 < half.length ? (half[i * 2]! << 4) | half[i * 2 + 1]! : (i - half.length / 2) % 2 ? 0x11 : 0xec;
  const size = room / blocks;
  const parts = Array.from({ length: blocks }, (_, i) => full.slice(i * size, (i + 1) * size));
  const repairs = parts.map((part) => repairBytes(part, ec));
  const turns = (all: Uint8Array[], length: number): number[] => Array.from({ length }, (_, i) => all.map((part) => part[i]!)).flat();
  return { version, bytes: Uint8Array.from([...turns(parts, size), ...turns(repairs, ec)]) };
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Fifteen bits that say "error correction M" and which mask was used. */
function formatBits(mask: number): number {
  let rest = mask;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  return ((mask << 10) | rest) ^ 0x5412;
}

/** How hard it is to read. Long lines, blocks and shapes like the corners cost points, and so does too much of one colour. */
function penalty(grid: boolean[][]): number {
  const size = grid.length;
  let points = 0;
  let dark = 0;
  for (const read of [(a: number, b: number) => grid[a]![b]!, (a: number, b: number) => grid[b]![a]!]) {
    for (let a = 0; a < size; a++) {
      const line = Array.from({ length: size }, (_, b) => (read(a, b) ? '1' : '0')).join('');
      for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) points += run.length - 2;
      for (let b = 0; b + 11 <= size; b++) if (/^(?:10111010000|00001011101)$/.test(line.slice(b, b + 11))) points += 40;
    }
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (grid[y]![x]) dark++;
      if (x && y && grid[y]![x] === grid[y - 1]![x] && grid[y]![x] === grid[y]![x - 1] && grid[y]![x] === grid[y - 1]![x - 1]) points += 3;
    }
  return points + Math.floor(Math.abs((dark * 100) / size ** 2 - 50) / 5) * 10;
}

/** The squares of the code, row by row. True is dark. Leave four squares empty on each side. */
export function qrCode(text: string): boolean[][] {
  const { version, bytes } = toBytes(text);
  const size = 17 + version * 4;
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  /** Squares with a meaning of their own, which hold no data. */
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y]![x] = dark;
    fixed[y]![x] = true;
  };
  /** Rings around a middle: `light` are the distances that stay light. */
  const rings = (cx: number, cy: number, reach: number, light: number[]): void => {
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) set(cx + x, cy + y, !light.includes(Math.max(Math.abs(x), Math.abs(y))));
  };
  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) rings(x, y, 4, [2, 4]);
  rings(size - 7, size - 7, 2, [1]);

  const putFormat = (mask: number): void => {
    const bits = formatBits(mask);
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> i) & 1) === 1;
      if (i < 8) set(size - 1 - i, 8, dark);
      else set(8, size - 15 + i, dark);
      if (i < 6) set(8, i, dark);
      else if (i < 8) set(8, i + 1, dark);
      else if (i === 8) set(7, 8, dark);
      else set(14 - i, 8, dark);
    }
    set(8, size - 8, true);
  };
  putFormat(0);

  // The bits go up and down in columns of two, from the right, and jump over the line at 6.
  let bit = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = up ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (fixed[y]![x]) continue;
        grid[y]![x] = ((bytes[bit >> 3] ?? 0) >> (7 - (bit & 7))) % 2 === 1;
        bit++;
      }
    }
  }

  const flip = (mask: number): void => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && MASKS[mask]!(x, y)) grid[y]![x] = !grid[y]![x];
  };
  let best = { mask: 0, points: Infinity };
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    putFormat(mask);
    const points = penalty(grid);
    if (points < best.points) best = { mask, points };
    flip(mask);
  }
  flip(best.mask);
  putFormat(best.mask);
  return grid;
}
