import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Area, AreaId } from '../../../shared/types.ts';
import type { Anchor } from '../brain/types.ts';
import { areaColor } from '../../ui/index.ts';
import css from './lines.module.css';

/** Where a line leaves its block, and where it bends toward the brain. */
interface Port {
  x: number;
  y: number;
  bend: number;
}

const BEND = 22;

/**
 * Thin lines from each block to its lobe. They move with the brain, up to once per frame,
 * so everything here writes to the picture directly and never through React.
 */
export function useLines(map: RefObject<HTMLElement | null>, areas: Area[], chosen: AreaId | null) {
  const picture = useRef<SVGSVGElement>(null);
  const entrance = useRef<SVGPathElement>(null);
  const ports = useRef(new Map<string, Port>());
  const anchors = useRef<Anchor[]>([]);
  const frame = useRef(0);

  const draw = useCallback((): void => {
    frame.current = 0;
    const svg = picture.current;
    if (!svg) return;
    for (const { region, x, y, front } of anchors.current) {
      if (region === 'brainstem') entrance.current!.setAttribute('d', `M${Math.round(svg.clientWidth / 2)} 0L${x.toFixed(1)} ${y.toFixed(1)}`);
      const group = svg.querySelector<SVGGElement>(`[data-region="${region}"]`);
      const port = ports.current.get(region);
      if (!group || !port) continue;
      const [path, end] = group.children;
      path!.setAttribute('d', `M${port.x} ${port.y}H${port.bend}L${x.toFixed(1)} ${y.toFixed(1)}`);
      end!.setAttribute('cx', x.toFixed(1));
      end!.setAttribute('cy', y.toFixed(1));
      group.toggleAttribute('data-far', !front);
      group.setAttribute('visibility', 'visible');
    }
  }, []);
  const later = useCallback((): void => {
    frame.current ||= requestAnimationFrame(draw);
  }, [draw]);

  const measure = useCallback((): void => {
    // The picture lies exactly over the brain, so both use the same positions.
    const box = picture.current?.getBoundingClientRect();
    if (!box) return;
    ports.current.clear();
    for (const start of map.current!.querySelectorAll<HTMLElement>('[data-port]')) {
      const { left, right, top, height } = start.getBoundingClientRect();
      const side = start.closest('[data-side]')!;
      const edges = (start.closest('[data-open]') ?? side).getBoundingClientRect();
      const isLeft = side.getAttribute('data-side') === 'left';
      const open = start.closest('[data-open]') !== null;
      const x = open ? (isLeft ? edges.right : edges.left) : isLeft ? right + 10 : left - 10;
      const bend = isLeft ? edges.right + BEND : edges.left - BEND;
      ports.current.set(start.dataset.port!, { x: Math.round(x - box.left), y: Math.round(top + height / 2 - box.top) + 0.5, bend: Math.round(bend - box.left) });
    }
    later();
  }, [map, later]);

  // Names, counts and the open area all move the starting points.
  useLayoutEffect(measure);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(map.current!);
    void document.fonts.ready.then(measure);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [map, measure]);

  const onAnchors = useCallback(
    (now: Anchor[]): void => {
      anchors.current = now;
      later();
    },
    [later],
  );

  /** Shows that something new went into the brainstem, where the inbox lives. */
  const arrive = (): void => {
    const path = entrance.current!;
    const length = path.getTotalLength();
    if (!length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const bright = { stroke: 'var(--text)', strokeWidth: '2' };
    path.animate([{ ...bright, strokeDasharray: `0 ${length}` }, { ...bright, strokeDasharray: `${length} 0` }], { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  };

  const lines = (
    <svg ref={picture} className={css.lines} data-chosen={chosen ? '' : undefined} aria-hidden>
      <path ref={entrance} className={css.entrance} />
      {areas.map((area) => (
        <g key={area.id} data-region={area.region} data-on={area.id === chosen ? '' : undefined} visibility="hidden" style={{ color: area.id === chosen ? 'var(--accent)' : areaColor(area.hue) }}>
          <path />
          <circle r="3.5" />
        </g>
      ))}
    </svg>
  );
  return { lines, onAnchors, arrive };
}
