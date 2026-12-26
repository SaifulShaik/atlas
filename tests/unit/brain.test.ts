import { describe, expect, it } from 'vitest';
import { weaveDots } from '../../client/features/brain/dots.ts';
import { boxAt, overlaps } from '../../client/features/brain/labels.ts';
import { alongLink } from '../../client/features/brain/links.ts';
import { findSpots, placeNotes } from '../../client/features/brain/place.ts';
import { cerebellum, cerebrum, REGION_LIST, regionAt, type Point } from '../../client/features/brain/shape.ts';
import type { BrainNode } from '../../client/features/brain/types.ts';
import { facing, MAX_PITCH, nearestTurn, View } from '../../client/features/brain/view.ts';

const dots = weaveDots();
const spots = findSpots(dots);

const note = (i: number, region = REGION_LIST[i % 8]!): BrainNode => ({ id: `Folder/Note ${i}.md`, title: `Note ${i}`, area: null, region, hue: null, degree: 0, created: 1000 + i });
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A view that looks straight at a place. */
function lookAt(face: Point): View {
  const view = new View();
  view.resize(1200, 800);
  Object.assign(view, facing(face));
  view.update();
  return view;
}

describe('the shape', () => {
  it('is the same every time', () => {
    expect(weaveDots()).toEqual(dots);
  });

  it('has enough dots to look like a brain and few enough to stay fast', () => {
    expect(dots.count).toBeGreaterThan(14_000);
    expect(dots.count).toBeLessThan(22_000);
    expect(dots.positions.every(Number.isFinite)).toBe(true);
    expect(dots.normals.every(Number.isFinite)).toBe(true);
  });

  it('is about as long, wide and high as a real one', () => {
    const size = [0, 1, 2].map((axis) => {
      const values = Array.from({ length: dots.count }, (_, i) => i).filter((i) => dots.regions[i]! < 8).map((i) => dots.positions[i * 3 + axis]!);
      return values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b));
    });
    expect(size[2]).toBeCloseTo(1, 1);
    expect(size[0]! / size[2]!).toBeCloseTo(0.8, 1);
    expect(size[1]! / size[2]!).toBeCloseTo(0.63, 1);
  });

  it('keeps a gap between the two halves', () => {
    for (let i = 0; i < dots.count; i++) if (dots.regions[i]! < 8) expect(Math.abs(dots.positions[i * 3]!)).toBeGreaterThan(0.004);
  });

  it('fills every region on its own side', () => {
    REGION_LIST.forEach((region, r) => {
      const xs = Array.from(dots.regions).flatMap((one, i) => (one === r ? [dots.positions[i * 3]!] : []));
      expect(xs.length).toBeGreaterThan(900);
      if (region.endsWith('-left')) expect(Math.min(...xs)).toBeGreaterThan(0);
      if (region.endsWith('-right')) expect(Math.max(...xs)).toBeLessThan(0);
    });
  });
});

describe('regions', () => {
  it.each([
    ['frontal-left', [0.15, 0.1, 0.45]],
    ['frontal-right', [-0.2, 0.28, 0.15]],
    ['parietal-left', [0.2, 0.3, -0.18]],
    ['temporal-right', [-0.38, -0.15, 0.05]],
    ['occipital-left', [0.12, 0, -0.48]],
    ['cerebellum', [0.12, -0.36, -0.32]],
    ['brainstem', [0.02, -0.55, -0.1]],
  ] as const)('puts %s where it belongs', (region, [x, y, z]) => {
    expect(regionAt(x, y, z)).toBe(region);
  });
});

describe('places of notes', () => {
  const nodes = Array.from({ length: 200 }, (_, i) => note(i));
  const placed = placeNotes(nodes, dots, spots);

  it('puts each note on the surface of its region', () => {
    for (const { node, at } of placed.values()) {
      const region = REGION_LIST.indexOf(node.region);
      let nearest = Infinity;
      for (let i = 0; i < dots.count; i++) {
        // Near a border, a dot of the next region can be even closer.
        if (dots.regions[i] === region) nearest = Math.min(nearest, distance(at, [dots.positions[i * 3]!, dots.positions[i * 3 + 1]!, dots.positions[i * 3 + 2]!]));
      }
      expect(nearest).toBeLessThan(0.007);
    }
  });

  it('never moves a note when a new one arrives', () => {
    const later = placeNotes([note(999), ...nodes].map((one) => (one.id === 'Folder/Note 999.md' ? { ...one, created: 5000 } : one)), dots, spots);
    for (const [id, { at }] of placed) expect(later.get(id)!.at).toEqual(at);
  });

  it('does not depend on the order of the list', () => {
    expect(placeNotes([...nodes].reverse(), dots, spots).get(nodes[7]!.id)).toEqual(placed.get(nodes[7]!.id));
  });

  it('spreads notes out', () => {
    const inside = [...placed.values()].filter(({ node }) => node.region === 'parietal-left');
    for (const a of inside) for (const b of inside) if (a !== b) expect(distance(a.at, b.at)).toBeGreaterThan(0.03);
  });

  it('gives each of 2,000 notes in one region its own place', () => {
    const crowd = placeNotes(Array.from({ length: 2000 }, (_, i) => note(i, 'brainstem')), dots, spots);
    expect(new Set(Array.from(crowd.values(), ({ at }) => at.map((n) => n.toFixed(5)).join())).size).toBe(2000);
  });

  it('shows every note once the brain has turned to it', () => {
    for (const { at, face } of placed.values()) expect(lookAt(face).clarity(...at)).toBeGreaterThan(0.8);
  });
});

describe('links', () => {
  // Only skills live in the cerebellum, and they have no links.
  const regions = REGION_LIST.filter((region) => region !== 'cerebellum');
  const all = [...placeNotes(Array.from({ length: 144 }, (_, i) => note(i, regions[i % 9])), dots, spots).values()];
  const links = all.flatMap((a, i) => all.slice(i + 1).filter((_, j) => j % 4 === 0).map((b) => [a.at, b.at] as const));

  it('start and end at their notes', () => {
    for (const [a, b] of links) {
      expect(distance(alongLink(a, b, 0), a)).toBeLessThan(1e-6);
      expect(distance(alongLink(a, b, 1), b)).toBeLessThan(1e-6);
    }
  });

  it('bend around the brain, and only a few dip into it a little', () => {
    const dips = links.map(([a, b]) => {
      let deepest = 0;
      for (let t = 0.1; t < 0.95; t += 0.1) {
        const p = alongLink(a, b, t);
        expect(Math.hypot(...p)).toBeLessThan(0.75);
        deepest = Math.max(deepest, -cerebrum(...p), -cerebellum(...p));
      }
      return deepest;
    });
    expect(Math.max(...dips)).toBeLessThan(0.13);
    expect(dips.filter((dip) => dip > 0.06).length / dips.length).toBeLessThan(0.02);
  });

  it('has a way between opposite sides', () => {
    expect(alongLink([0.4, 0.02, 0], [-0.4, 0.02, 0], 0.5).every(Number.isFinite)).toBe(true);
  });
});

describe('the view', () => {
  it('puts the middle of the brain in the middle of the free space', () => {
    const view = new View();
    view.resize(1000, 600);
    view.update(400, 300, 800, 600);
    view.project(0, -0.1, 0);
    expect(view.at.x).toBeCloseTo(400, 3);
    expect(view.at.y).toBeCloseTo(300, 3);
    expect(view.at.depth).toBeCloseTo(1, 5);
  });

  it('shows the left side with the front at the left', () => {
    const view = lookAt([1, 0, 0]);
    view.project(0, 0, 0.5);
    const front = view.at.x;
    view.project(0, 0, -0.5);
    expect(front).toBeLessThan(view.at.x);
    expect(view.clarity(0.4, 0.05, 0)).toBeGreaterThan(0.9);
    expect(view.clarity(-0.4, 0.05, 0)).toBeLessThan(0.05);
  });

  it('turns the short way', () => {
    expect(nearestTurn(3, -3)).toBeCloseTo(2 * Math.PI - 3);
    expect(nearestTurn(100, 0)).toBeCloseTo(32 * Math.PI, 0);
    expect(Math.abs(facing([0, 1, 0]).pitch)).toBeLessThan(MAX_PITCH);
  });
});

describe('names', () => {
  it('stand beside their mark, never on it', () => {
    for (let side = 0; side < 4; side++) expect(overlaps(boxAt(side, 100, 100, 80), { x: 96, y: 96, width: 8, height: 8 })).toBe(false);
  });
});
