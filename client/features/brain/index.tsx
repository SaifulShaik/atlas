import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { AreaId, BrainRegion } from '../../../shared/types.ts';
import { go, useIsHome, useRoute } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { useRedness } from '../../store/records.ts';
import { openNote } from '../../store/tabs.ts';
import { openCapture, useUi } from '../../store/ui.ts';
import { useAreas, useSettings } from '../../store/vault.ts';
import { Button } from '../../ui/index.ts';
import { Areas } from './Areas.tsx';
import css from './brain.module.css';
import { useBrainData } from './data.ts';
import { HoverCard, type Hover } from './HoverCard.tsx';
import { Home } from './Home.tsx';
import { AreaPanel, NotePanel, SkillPanel } from './Panel.tsx';
import { Search, useNoteSearch } from './Search.tsx';
import { isSkill, skillId, useSkillNodes } from './skills.ts';
import { useSize } from './useSize.ts';
import { ViewMenu, type Only } from './ViewMenu.tsx';

const BrainCanvas = lazy(() => import('./BrainCanvas.tsx'));

/** Below this width of the view the panel becomes a sheet at the bottom. The style sheets use the same number. */
const NARROW = 640;
const PANEL = 320;
/** The part of the height that the words of a conversation get. talk.module.css uses the same numbers. */
const WORDS = { wide: 0.36, narrow: 0.5 };

const plural = (count: number, one: string, many = `${one}s`): string => `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;

export default function BrainView() {
  const notes = useBrainData();
  const skills = useSkillNodes();
  const areas = useAreas();
  const { brain } = useSettings();
  const route = useRoute((state) => state.route);
  const [hover, setHover] = useState<Hover | null>(null);
  const [near, setNear] = useState<BrainRegion | null>(null);
  const [kept, setKept] = useState<AreaId | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [only, setOnly] = useState<Only>(null);
  const [query, setQuery] = useState('');
  const red = useRedness();
  const hits = useNoteSearch(useDeferredValue(query), notes.nodes);
  const isHome = useIsHome();
  const isTalking = useUi((state) => !!state.talk);
  const isStage = isHome && isTalking && !ON_PHONE;
  const view = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(view);

  const data = useMemo(() => (skills.length ? { nodes: [...notes.nodes, ...skills], edges: notes.edges } : notes), [notes, skills]);
  const hues = useMemo(() => Object.fromEntries(areas.map((area) => [area.region, area.hue])), [areas]);
  const matches = useMemo(() => {
    if (hits) return new Set(hits.map(({ item }) => item.id));
    return only && new Set(notes.nodes.filter(({ mark }) => mark && (mark === 'defect') === (only === 'defects')).map(({ id }) => id));
  }, [hits, only, notes]);

  const wanted = route.view === 'brain' ? route.note : undefined;
  const chosen = wanted && data.nodes.some((node) => node.id === wanted) ? wanted : null;
  const area = areas.find(({ id }) => id === kept);

  /** The first choice and the last step back are places to return to. Hops between notes are not. */
  const choose = (id: string | null): void => {
    if (id !== chosen) go({ view: 'brain', note: id ?? undefined }, { replace: !!id && !!chosen });
  };
  const close = (): void => {
    if (isStage) useUi.setState({ talk: false });
    else if (query) setQuery('');
    else if (chosen) choose(null);
    else if (kept) setKept(null);
    else setOnly(null);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const narrow = width > 0 && width < NARROW;
  const open = !isStage && (!!chosen || !!area);
  const inset = isStage
    ? { top: narrow ? 0 : -24, bottom: height * (WORDS[narrow ? 'narrow' : 'wide'] - 0.04) }
    : narrow
      ? { top: 56, bottom: open ? height * 0.5 : 164 }
      : { top: 24, right: open ? PANEL : 0, bottom: 84 };
  const label = `Brain with ${plural(notes.nodes.length, 'note')} in ${plural(areas.length, 'area')} and ${plural(notes.edges.length, 'link')}. The arrow keys turn it, plus and minus zoom.`;

  return (
    <div ref={view} className={cx(css.view, isStage && css.stage, open && (narrow ? css.sheet : css.open))}>
      <h1 className="sr-only">Brain</h1>
      <Suspense fallback={null}>
        <BrainCanvas
          className={css.canvas}
          data={data}
          label={label}
          focus={chosen}
          highlight={isStage ? null : (near ?? (chosen ? null : (area?.region ?? null)))}
          hues={hues}
          red={isStage ? undefined : red}
          matches={isStage ? null : matches}
          talk={isStage}
          labels={brain.labels}
          spin={brain.spin}
          inset={inset}
          resetKey={resetKey}
          onHover={(node, at) => setHover(node && at && { node, at })}
          onSelect={(node) => !isStage && (node ? choose(node.id) : close())}
          onOpen={(node) => !isSkill(node.id) && openNote(node.id)}
        />
      </Suspense>
      <Search query={query} setQuery={setQuery} hits={hits} onPick={choose} />
      {hover && !isStage && hover.node.id !== chosen && <HoverCard hover={hover} width={width} height={height} />}
      <Home>
        {notes.nodes.length === 0 && (
          <div className={css.first}>
            <p>Every note you write becomes a point on this brain.</p>
            <Button onClick={() => openCapture()}>Capture the first thought</Button>
          </div>
        )}
      </Home>
      <Areas kept={kept} onKeep={(id) => (setKept(id), id && chosen && choose(null))} onNear={setNear} />
      <ViewMenu only={only} onOnly={setOnly} onReset={() => setResetKey((key) => key + 1)} />
      {chosen && isSkill(chosen) ? (
        <SkillPanel key="skill" id={skillId(chosen)} onClose={() => choose(null)} />
      ) : chosen ? (
        <NotePanel key="note" path={chosen} onPick={choose} onClose={() => choose(null)} />
      ) : (
        area && <AreaPanel key="area" area={area} onPick={choose} onClose={() => setKept(null)} />
      )}
    </div>
  );
}
