import type { AreaId, BrainRegion, NotePath } from '../../../shared/types.ts';

/** What a note stands for, when it is more than a note. "soon" is a subscription to be reminded of. */
export type Mark = 'subscription' | 'soon' | 'defect';

export interface BrainNode {
  /** Note path, or "skill:<id>" for a skill in the cerebellum. */
  id: string;
  title: string;
  area: AreaId | null;
  region: BrainRegion;
  /** Area colour step, or null for grey. */
  hue: number | null;
  mark?: Mark;
  /** Connected notes. Bigger numbers get bigger marks. */
  degree: number;
  /** Notes keep their place: older ones are placed first and never move for newer ones. */
  created: number;
}

export interface BrainData {
  nodes: BrainNode[];
  /** Pairs of node ids, each pair once. */
  edges: [string, string][];
}

/** Where a region is on screen right now, for lines that lead to it. */
export interface Anchor {
  region: BrainRegion;
  x: number;
  y: number;
  /** False when the region is on the far side of the brain. */
  front: boolean;
}

export interface BrainCanvasProps {
  data: BrainData;
  /** Says what the picture shows, for screen readers. */
  label: string;
  /** The chosen note: its links light up and the brain turns to show it. */
  focus?: NotePath | null;
  /** One region glows and the rest dims. */
  highlight?: BrainRegion | null;
  /** Colour step of each region's area, for regions that have no notes yet. */
  hues?: Partial<Record<BrainRegion, number>>;
  /** How much is wrong in a region, from 0 to 1. Its dots turn red by as much. Keep the object the same while nothing changed. */
  red?: Partial<Record<BrainRegion, number>>;
  /** Only these notes stay bright, for example the hits of a search. */
  matches?: ReadonlySet<string> | null;
  labels?: 'none' | 'few' | 'all';
  /** Slowly turns while nobody touches it. Always still with reduced motion. */
  spin?: boolean;
  /** Drag to turn, wheel to zoom, click to choose. Off for small pictures. */
  interactive?: boolean;
  /** Moves the brain off centre, as a share of the size: { x: 0.1, y: 0 }. */
  offset?: { x: number; y: number };
  /** CSS pixels at the edges that something else covers. The brain stays in the middle of the rest and fits into it. */
  inset?: { top?: number; right?: number; bottom?: number };
  /**
   * True while a conversation is held in front of the brain: notes, links and names step back, and it does not turn by
   * itself. False lets it react to a conversation beside it. Without it the brain takes no part.
   */
  talk?: boolean;
  /** Turn and tilt of the first view, in radians. Without it the brain shows its left side from behind. */
  home?: { yaw: number; pitch: number };
  /** A new value turns the brain back to its first view. */
  resetKey?: number;
  onHover?: (node: BrainNode | null, at: { x: number; y: number } | null) => void;
  onSelect?: (node: BrainNode | null) => void;
  /** Double click or Enter. */
  onOpen?: (node: BrainNode) => void;
  /** Called while the brain moves. Write positions straight to the DOM, not to React state. */
  onAnchors?: (anchors: Anchor[]) => void;
  className?: string;
}
