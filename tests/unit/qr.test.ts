import { describe, expect, it } from 'vitest';
import { qrCode } from '../../shared/qr.ts';

/** Reads a code the way a phone does, but forgives nothing: one wrong square and it fails. Written apart from the maker. */
function readStrictly(grid: boolean[][]): string {
  const size = grid.length;
  const at = (x: number, y: number): number => Number(grid[y]![x]);
  const corner = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [left, top] of [[0, 0], [size - 7, 0], [0, size - 7]] as const) expect(corner.map((_, y) => corner.map((_, x) => at(left + x, top + y)).join(''))).toEqual(corner);

  // The two copies of the format have to agree.
  const spots = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]] as const;
  const first = Number.parseInt(spots.map(([x, y]) => at(x, y)).join(''), 2);
  const second = Number.parseInt([...Array.from({ length: 7 }, (_, i) => at(8, size - 1 - i)), ...Array.from({ length: 8 }, (_, i) => at(size - 8 + i, 8))].join(''), 2);
  expect(second).toBe(first);
  // From the table in the standard: error correction M with masks 0 to 7.
  const mask = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'].indexOf(first.toString(2));
  expect(mask).toBeGreaterThanOrEqual(0);
  const flipped = (x: number, y: number): boolean =>
    [(x + y) % 2, y % 2, x % 3, (x + y) % 3, (Math.trunc(x / 3) + Math.trunc(y / 2)) % 2, ((x * y) % 2) + ((x * y) % 3), (((x * y) % 2) + ((x * y) % 3)) % 2, (((x + y) % 2) + ((x * y) % 3)) % 2][mask] === 0;
  const taken = (x: number, y: number): boolean => (x < 9 && y < 9) || (x > size - 9 && y < 9) || (x < 9 && y > size - 9) || x === 6 || y === 6 || (Math.abs(x - size + 7) < 3 && Math.abs(y - size + 7) < 3);

  let bits = '';
  const columns = Array.from({ length: (size - 1) / 2 }, (_, i) => (size - 1 - i * 2 > 6 ? size - 1 - i * 2 : size - 2 - i * 2));
  columns.forEach((x, i) => {
    for (let step = 0; step < size; step++) {
      const y = i % 2 ? step : size - 1 - step;
      for (const column of [x, x - 1]) if (!taken(column, y)) bits += at(column, y) ^ Number(flipped(column, y));
    }
  });
  const bytes = Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2));

  const [ec, blocks] = ({ 25: [16, 1], 29: [26, 1], 33: [18, 2], 37: [24, 2], 41: [16, 4] } as Record<number, [number, number]>)[size]!;
  const parts = Array.from({ length: blocks }, (_, block) => bytes.filter((_, i) => i % blocks === block));
  const double = (value: number): number => (value * 2) ^ (value > 127 ? 285 : 0);
  // A block without mistakes is zero at each of these powers.
  for (const part of parts)
    for (let power = 0; power < ec; power++) {
      const sum = part.reduce((total, byte) => {
        let next = total;
        for (let i = 0; i < power; i++) next = double(next);
        return next ^ byte;
      }, 0);
      expect(sum).toBe(0);
    }
  const text = parts.flatMap((part) => part.slice(0, -ec)).map((byte) => byte.toString(2).padStart(8, '0')).join('');
  expect(text.slice(0, 4)).toBe('0100');
  const length = Number.parseInt(text.slice(4, 12), 2);
  return new TextDecoder().decode(Uint8Array.from({ length }, (_, i) => Number.parseInt(text.slice(12 + i * 8, 20 + i * 8), 2)));
}

describe('QR codes', () => {
  it.each(['https://a.b', `https://192.168.1.5:4337/pair#${'aB3_-x7'.repeat(5)}`, 'Zürich £', ...[26, 27, 42, 43, 62, 63, 84, 85, 106].map((length) => 'y'.repeat(length))])('says %s', (text) => {
    expect(readStrictly(qrCode(text))).toBe(text);
  });

  it('refuses what does not fit', () => {
    expect(() => qrCode('y'.repeat(107))).toThrow('too long');
  });

  it('draws the same squares that a phone has read', () => {
    // This one was read by the QR detector of macOS.
    expect(qrCode('https://a.b').map((row) => Number.parseInt(row.map(Number).join(''), 2).toString(16))).toMatchInlineSnapshot(`
      [
        "1fcce7f",
        "1045f41",
        "1752a5d",
        "175e65d",
        "175e35d",
        "105a041",
        "1fd557f",
        "1d500",
        "17c117c",
        "a2ce02",
        "f6bfab",
        "89aa01",
        "3636d7",
        "15bc32a",
        "16ff07b",
        "17a2531",
        "16ee1f4",
        "15d18",
        "1fccf57",
        "1059b1a",
        "17517f4",
        "175805d",
        "175f24d",
        "104a6b9",
        "1fde13f",
      ]
    `);
  });
});
