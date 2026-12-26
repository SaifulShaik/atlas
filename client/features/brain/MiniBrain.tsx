import { useEffect, useRef, useState } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { useResolvedTheme } from '../../app/theme.ts';
import { cx } from '../../lib/cx.ts';
import { showInBrain } from '../../store/actions.ts';
import { useArea } from '../../store/vault.ts';
import { useBrainData } from './data.ts';
import { drawDots, drawLink, drawMark } from './flat.ts';
import { alongLink } from './links.ts';
import { loadBrain, type Brain } from './load.ts';
import css from './mini.module.css';
import { readColors } from './picture.ts';
import { placesOf } from './place.ts';
import { REGION_LIST, type Point } from './shape.ts';
import type { BrainData } from './types.ts';
import { facing, View } from './view.ts';

/** Every other dot is enough at this size. */
const EVERY = 2;
/** Space around the brain, in pixels. A mark at the edge still fits. */
const MARGIN = 8;

/** Fills the space with the brain and these links, whichever side it shows. */
function fit(view: View, { positions, count }: Brain['dots'], links: [Point, Point][]): void {
  view.zoom = 1;
  view.update();
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  const add = (x: number, y: number, z: number): void => {
    view.project(x, y, z);
    box.left = Math.min(box.left, view.at.x);
    box.right = Math.max(box.right, view.at.x);
    box.top = Math.min(box.top, view.at.y);
    box.bottom = Math.max(box.bottom, view.at.y);
  };
  for (let i = 0; i < count * 3; i += 24) add(positions[i]!, positions[i + 1]!, positions[i + 2]!);
  for (const [from, to] of links) for (let t = 0; t <= 1; t += 0.125) add(...alongLink(from, to, t));
  const { width, height } = view;
  view.zoom = Math.min((width - 2 * MARGIN) / (box.right - box.left), (height - 2 * MARGIN) / (box.bottom - box.top));
  view.update(width / 2 + (width / 2 - (box.left + box.right) / 2) * view.zoom, height / 2 + (height / 2 - (box.top + box.bottom) / 2) * view.zoom);
}

function draw(canvas: HTMLCanvasElement, brain: Brain, data: BrainData, path: NotePath): void {
  const context = canvas.getContext('2d');
  const places = placesOf(data, brain);
  const here = places.get(path);
  const { clientWidth, clientHeight } = canvas;
  if (!context || !here || !clientWidth) return;
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(clientWidth * ratio);
  canvas.height = Math.round(clientHeight * ratio);
  context.scale(ratio, ratio);

  const colors = readColors(canvas);
  const regions = new Float32Array(REGION_LIST.flatMap(() => [...colors.ink, 0.8]));
  const view = new View();
  view.resize(clientWidth, clientHeight);
  // Halfway between the usual view and the side the note is on: it is in sight and the brain still looks like one.
  const { yaw, pitch } = facing(here.face);
  view.yaw = yaw + (yaw < 0 ? -0.35 : 0.35);
  view.pitch = pitch * 0.5 + 0.08;
  const others = data.edges.flatMap(([a, b]) => (a === path ? [b] : b === path ? [a] : [])).flatMap((id) => places.get(id) ?? []);
  fit(view, brain.dots, others.map((other) => [here.at, other.at]));
  drawDots(context, view, brain.dots, { colors, regions }, EVERY);
  context.lineWidth = 1;
  for (const other of others) drawLink(context, view, here.at, other.at, colors.accent, 0.7);
  for (const { at, node } of others) drawMark(context, view, at, 4, colors.areas[node.hue ?? 8]!, colors.paper, Math.max(0.25, view.clarity(...at)));
  drawMark(context, view, here.at, 7, colors.accent, colors.paper);
}

/** A small, still brain that shows where one note sits and what it touches. For side panels. */
export default function MiniBrain({ path, className }: { path: NotePath; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [brain, setBrain] = useState<Brain | null>(null);
  const data = useBrainData();
  const node = data.nodes.find(({ id }) => id === path);
  const area = useArea(node?.area);
  const theme = useResolvedTheme((state) => state.theme);
  const shown = !!node;

  // Making the brain takes a moment of work, so it waits until someone can see this place.
  useEffect(() => {
    if (!shown) return;
    let gone = false;
    const sight = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      sight.disconnect();
      void loadBrain().then((ready) => !gone && setBrain(ready));
    });
    sight.observe(canvas.current!);
    return () => {
      gone = true;
      sight.disconnect();
    };
  }, [shown]);

  useEffect(() => {
    if (!brain || !shown) return;
    const element = canvas.current!;
    // It calls once right away, and not at all while the page is hidden.
    const size = new ResizeObserver(() => draw(element, brain, data, path));
    size.observe(element);
    return () => size.disconnect();
  }, [brain, data, path, theme, shown]);

  // Templates have no place in the brain.
  if (!node) return null;
  return (
    <button type="button" className={cx(css.mini, brain && css.ready, className)} aria-label={`Show "${node.title}" in the brain${area ? `. It is in ${area.name}` : ''}.`} onClick={() => showInBrain(path)}>
      <canvas ref={canvas} aria-hidden />
    </button>
  );
}
