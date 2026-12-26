import { useEffect, useRef, useState } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { useResolvedTheme } from '../../app/theme.ts';
import { cx } from '../../lib/cx.ts';
import { showInBrain } from '../../store/actions.ts';
import { useArea } from '../../store/vault.ts';
import { useBrainData } from './data.ts';
import { drawDots, drawLink, drawMark } from './flat.ts';
import { loadBrain, type Brain } from './load.ts';
import css from './mini.module.css';
import { readColors } from './picture.ts';
import { placesOf } from './place.ts';
import { REGION_LIST } from './shape.ts';
import type { BrainData } from './types.ts';
import { facing, View } from './view.ts';

/** Every other dot is enough at this size. */
const EVERY = 2;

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
  const regions = new Float32Array(REGION_LIST.length * 4).fill(0.8);
  const view = new View();
  view.resize(clientWidth, clientHeight);
  // Halfway between the usual view and the side the note is on: it is in sight and the brain still looks like one.
  const { yaw, pitch } = facing(here.face);
  view.yaw = yaw + (yaw < 0 ? -0.35 : 0.35);
  view.pitch = pitch * 0.5 + 0.08;
  view.zoom = 1.3;
  view.update();
  drawDots(context, view, brain.dots, { colors, regions }, EVERY);

  const others = data.edges.flatMap(([a, b]) => (a === path ? [b] : b === path ? [a] : [])).flatMap((id) => places.get(id) ?? []);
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

  useEffect(() => {
    let gone = false;
    void loadBrain().then((ready) => !gone && setBrain(ready));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    if (!brain || !shown) return;
    const element = canvas.current!;
    const redraw = (): void => draw(element, brain, data, path);
    redraw();
    const size = new ResizeObserver(redraw);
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
