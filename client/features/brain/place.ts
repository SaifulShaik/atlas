import type { BrainDots } from './dots.ts';
import { randomNumbers, REGION_LIST, type Point } from './shape.ts';
import type { Brain } from './load.ts';
import type { BrainData, BrainNode } from './types.ts';
import { CENTER, EYE_DISTANCE, facing, matter, SKIP } from './view.ts';

export interface PlacedNote {
  node: BrainNode;
  /** Point on the surface. */
  at: Point;
  /** The side it is best seen from. */
  face: Point;
}

const STEM = REGION_LIST.indexOf('brainstem');

const unit = (x: number, y: number, z: number): Point => {
  const size = 1 / (Math.hypot(x, y, z) || 1);
  return [x * size, y * size, z * size];
};

/** A place just above a dot, so that a note never sinks into the surface. */
function above({ positions, normals }: BrainDots, dot: number): Point {
  const i = dot * 3;
  return [positions[i]! + 0.006 * normals[i]!, positions[i + 1]! + 0.006 * normals[i + 1]!, positions[i + 2]! + 0.006 * normals[i + 2]!];
}

/** The side a dot is best seen from. The stem is thin, so there only its own direction counts. */
function faceOf({ normals, regions }: BrainDots, dot: number, at: Point): Point {
  const i = dot * 3;
  const pull = regions[dot] === STEM ? 0 : 1.5;
  const out = unit(at[0] - CENTER[0], at[1] - CENTER[1], at[2] - CENTER[2]);
  return unit(normals[i]! + pull * out[0], normals[i + 1]! + pull * out[1], normals[i + 2]! + pull * out[2]);
}

/** The eye when a face looks straight at the viewer. */
function eyeFor(face: Point): Point {
  const { yaw, pitch } = facing(face);
  const flat = EYE_DISTANCE * Math.cos(pitch);
  return [CENTER[0] - flat * Math.sin(yaw), CENTER[1] + EYE_DISTANCE * Math.sin(pitch), CENTER[2] + flat * Math.cos(yaw)];
}

/** Dots that make good places for notes: on top of a fold, and in plain sight once the brain has turned to them. */
export function findSpots(dots: BrainDots): Uint16Array {
  const spots: number[] = [];
  for (let i = 0; i < dots.count; i++) {
    if (dots.rise[i]! < 0.5) continue;
    const at = above(dots, i);
    if (matter(...at, eyeFor(faceOf(dots, i, at)), SKIP) < 0.012) spots.push(i);
  }
  return new Uint16Array(spots);
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** How many places a note looks at before it takes the one with the most room. */
const CHOICES = 32;

/**
 * Gives every note a place in its region. The id of a note decides which places it looks at,
 * and older notes choose first, so a new note never moves the others.
 */
export function placeNotes(nodes: BrainNode[], dots: BrainDots, spots: Uint16Array): Map<string, PlacedNote> {
  const regions = REGION_LIST.map((_, region) => {
    const list = Array.from(spots.filter((dot) => dots.regions[dot] === region));
    return { list, points: list.map((dot) => above(dots, dot)), room: new Float32Array(list.length).fill(9), taken: new Uint16Array(list.length) };
  });
  const placed = new Map<string, PlacedNote>();
  const order = [...nodes].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  for (const node of order) {
    const { list, points, room, taken } = regions[REGION_LIST.indexOf(node.region)]!;
    const next = randomNumbers(hash(node.id));
    let best = Math.floor(next() * list.length);
    for (let i = 1; i < CHOICES; i++) {
      const spot = Math.floor(next() * list.length);
      const free = taken[best]! - taken[spot]!;
      if (free > 0 || (free === 0 && room[spot]! > room[best]!)) best = spot;
    }
    const [x, y, z] = points[best]!;
    const face = faceOf(dots, list[best]!, points[best]!);
    // Notes that share a place stand around it.
    const beside = taken[best]! ? 0.0025 + 0.0012 * taken[best]! : 0;
    const turn = taken[best]! * 2.4;
    const across = unit(face[2], 0, -face[0]);
    taken[best]!++;
    placed.set(node.id, { node, face, at: [x + beside * Math.cos(turn) * across[0], y + beside * Math.sin(turn), z + beside * Math.cos(turn) * across[2]] });
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const distance = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
      if (distance < room[i]!) room[i] = distance;
    }
  }
  return placed;
}

const known = new WeakMap<BrainData, Map<string, PlacedNote>>();

/** The places of all notes, worked out once for everyone who shows the same data. */
export function placesOf(data: BrainData, { dots, spots }: Brain): Map<string, PlacedNote> {
  let places = known.get(data);
  if (!places) known.set(data, (places = placeNotes(data.nodes, dots, spots)));
  return places;
}
