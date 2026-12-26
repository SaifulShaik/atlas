import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { areaFacts, areaOfRun, realNotes, sidesOf } from '../../../shared/company.ts';
import type { AreaId } from '../../../shared/types.ts';
import { go, useRoute } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { useToday } from '../../lib/useToday.ts';
import { useRedness } from '../../store/records.ts';
import { openNote } from '../../store/tabs.ts';
import { useRuns } from '../../store/runs.ts';
import { useUi } from '../../store/ui.ts';
import { useAreas, useGraph, useNotes, useSettings } from '../../store/vault.ts';
import { AREAS_VIEW, useKind } from '../../store/workspaces.ts';
import { useBrainData } from '../brain/data.ts';
import { useSize } from '../brain/useSize.ts';
import { Below } from './Below.tsx';
import { Block } from './Block.tsx';
import { ComesIn } from './ComesIn.tsx';
import css from './company.module.css';
import { Details } from './Details.tsx';
import { useLines } from './Lines.tsx';

const BrainCanvas = lazy(() => import('../brain/BrainCanvas.tsx'));

/** From behind and a little above: left areas stand on the left, and the front of the brain is at the top. */
const HOME = { yaw: Math.PI, pitch: 0.62 };

/** Below this width everything stands in one column. */
const NARROW = 760;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** The whole company on one screen: what comes in, the areas around the brain, and what needs the founder. */
export default function CompanyView() {
  const kind = useKind();
  const all = useNotes();
  const graph = useGraph();
  const areas = useAreas();
  const settings = useSettings();
  const runs = useRuns((state) => state.runs);
  const data = useBrainData();
  const red = useRedness();
  const today = useToday();
  const sidebarOpen = useUi((state) => state.sidebarOpen);
  const wanted = useRoute(({ route }) => (route.view === 'company' ? route.area : undefined));

  const notes = useMemo(() => realNotes(all.values(), settings), [all, settings]);
  const facts = useMemo(() => areaFacts(notes, graph, areas, today), [notes, graph, areas, today]);
  const waiting = useMemo(() => runs.filter((run) => run.status === 'waiting'), [runs]);
  const hues = useMemo(() => Object.fromEntries(areas.map((area) => [area.region, area.hue])), [areas]);

  const chosen = facts.find(({ area }) => area.id === wanted) ?? null;
  const open = chosen?.area.id ?? null;

  const view = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(view);
  const narrow = width > 0 && width < NARROW;
  const sides = useMemo(() => (narrow ? { left: facts, right: [] } : sidesOf(facts)), [facts, narrow]);
  const { lines, onAnchors, arrive } = useLines(map, areas, open);

  const openSide = chosen && (sides.left.includes(chosen) ? 'left' : 'right');

  // In one column the open area can be far down.
  useEffect(() => {
    if (narrow && open) view.current!.querySelector('[data-open]')?.scrollIntoView({ block: 'start' });
  }, [narrow, open]);

  // Leaving an area turns the brain back, so that the lines are easy to follow again.
  const [turns, setTurns] = useState(0);
  const before = useRef(open);
  useEffect(() => {
    if (before.current && !open) setTurns((count) => count + 1);
    before.current = open;
  }, [open]);

  const back = (): void => {
    if (!open) return;
    const inside = view.current!.querySelector('[data-open]')?.contains(document.activeElement);
    go({ view: 'company' });
    // The name of the area stays, so the keyboard can go on from there.
    if (inside) view.current!.querySelector<HTMLElement>(`[data-area="${open}"]`)?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) back();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  /** Arrows go up and down a side, and across to the other one. With an area open they open the next. */
  const onArrow = (event: KeyboardEvent): void => {
    const from = event.target instanceof HTMLElement ? event.target.dataset.area : undefined;
    if (!from || event.metaKey || event.ctrlKey || event.altKey) return;
    const columns = [sides.left, sides.right].map((side) => side.map(({ area }) => area.id));
    const order = columns.flat();
    const at = order.indexOf(from);
    const column = columns[0]!.includes(from) ? 0 : 1;
    const across = (other: AreaId[]): AreaId | undefined => other[Math.min(columns[column]!.indexOf(from), other.length - 1)];
    const to: Record<string, AreaId | undefined> = {
      ArrowDown: order[at + 1],
      ArrowUp: order[at - 1],
      ArrowLeft: narrow ? undefined : column === 1 ? across(columns[0]!) : undefined,
      ArrowRight: narrow ? undefined : column === 0 ? across(columns[1]!) : undefined,
      Home: order[0],
      End: order.at(-1),
    };
    if (!(event.key in to)) return;
    event.preventDefault();
    const id = to[event.key];
    if (!id) return;
    view.current!.querySelector<HTMLElement>(`[data-area="${id}"]`)!.focus();
    if (open) go({ view: 'company', area: id }, { replace: true });
  };

  const onOutside = (event: MouseEvent): void => {
    if (event.target instanceof Element && !event.target.closest('[data-open], a, button, input, label, [role="application"]')) back();
  };

  // The style sheet and the brain need the same numbers.
  const side = Math.round(clamp((width - 144) / 4, 200, 400));
  const wide = Math.round(clamp(width * 0.33, 330, 440));
  const small = width < 1000 ? 140 : 150;
  const [left, right] = [openSide === 'left' ? wide : openSide ? small : side, openSide === 'right' ? wide : openSide ? small : side];
  const gaps = 2 * 48;

  const perBlock = (height - 330) / Math.max(1, sides.left.length, sides.right.length);
  const room = narrow || perBlock < 128 ? 1 : perBlock < 190 ? 2 : 3;

  const column = (name: 'left' | 'right') => (
    <div className={cx(css.side, css[name])} data-side={name}>
      {sides[name].map((item) => {
        const { id } = item.area;
        return (
          <Block key={id} facts={item} today={today} look={id === open ? 'open' : open && !narrow ? 'small' : 'normal'} room={room}>
            {id === open && <Details facts={item} drafts={waiting.filter((run) => areaOfRun(run, areas) === id)} today={today} />}
          </Block>
        );
      })}
    </div>
  );

  return (
    <div
      ref={view}
      className={cx(css.view, narrow && css.narrow, openSide === 'left' && css.openLeft, openSide === 'right' && css.openRight, !sidebarOpen && css.alone)}
      style={{ '--left': `${left}px`, '--right': `${right}px` } as CSSProperties}
      onClick={onOutside}
    >
      <h1 className="sr-only">{AREAS_VIEW[kind]}</h1>
      <ComesIn notes={notes} onArrive={arrive} />
      <div ref={map} className={css.map} onKeyDown={onArrow}>
        <h2 className="sr-only">Areas</h2>
        <div className={css.stage}>
          <Suspense fallback={null}>
            <BrainCanvas
              className={css.brain}
              data={data}
              label={`Brain of ${kind === 'personal' ? 'your areas' : 'the company'}. The areas follow as a list. The arrow keys turn it.`}
              highlight={chosen?.area.region ?? null}
              hues={hues}
              red={red}
              labels="none"
              spin={false}
              interactive={!narrow}
              home={HOME}
              resetKey={turns}
              inset={narrow ? undefined : { right: left + right + gaps }}
              offset={narrow || !width ? undefined : { x: (left + gaps / 2) / width, y: 0 }}
              onSelect={(node) => (node?.area ? go({ view: 'company', area: node.area }, { replace: !!open }) : back())}
              onOpen={(node) => openNote(node.id)}
              onAnchors={narrow ? undefined : onAnchors}
            />
          </Suspense>
        </div>
        {!narrow && lines}
        <div role="list" aria-label="Areas" className={css.areas}>
          {column('left')}
          {column('right')}
        </div>
        <Below notes={notes} graph={graph} runs={runs} today={today} narrow={narrow} />
      </div>
    </div>
  );
}
