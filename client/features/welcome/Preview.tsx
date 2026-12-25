import { CalendarDays, FileText, Inbox, LayoutTemplate, Paperclip, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useMemo, type ComponentType, type ReactNode } from 'react';
import type { Area, AreaId, Settings, StarterNote } from '../../../shared/types.ts';
import { inFolder, titleOf } from '../../../shared/paths.ts';
import { cx } from '../../lib/cx.ts';
import { Dot } from '../../ui/index.ts';
import type { BrainCanvasProps, BrainData } from '../brain/types.ts';
import css from './welcome.module.css';

/** Only a picture here. If it cannot load, the folders below say the same. */
const BrainCanvas = lazy<ComponentType<BrainCanvasProps>>(() => import('../brain/BrainCanvas.tsx').catch(() => ({ default: () => null })));

interface Props {
  name: string;
  path: string;
  folders: Settings['folders'];
  areas: (Area & { on: boolean })[];
  /** The starter notes that will be written. Keep the array stable while they stay the same. */
  notes: StarterNote[];
  /** Area the pointer or the keyboard is at. */
  near: AreaId | null;
}

/** The starter notes as points and lines, without the templates. */
function brainOf(notes: StarterNote[], areas: Area[]): BrainData {
  const shown = notes.filter((note) => !inFolder(note.path, 'Templates'));
  const known = new Set(shown.map((note) => note.path));
  const pairs = new Set(shown.flatMap((note) => note.links.filter((target) => known.has(target) && target !== note.path).map((target) => [note.path, target].sort().join('\n'))));
  const edges = Array.from(pairs, (pair) => pair.split('\n') as [string, string]);
  const nodes = shown.map((note, created) => {
    const area = areas.find(({ id }) => id === note.area);
    const degree = edges.filter((edge) => edge.includes(note.path)).length;
    return { id: note.path, title: titleOf(note.path), area: note.area, region: area?.region ?? ('brainstem' as const), hue: area?.hue ?? null, degree, created };
  });
  return { nodes, edges };
}

function Line({ icon, count, shown = true, near = false, children }: { icon: ReactNode; count?: number; shown?: boolean; near?: boolean; children: ReactNode }) {
  return (
    <li className={cx(css.line, !shown && css.gone, near && css.near)}>
      <div>
        {icon}
        <span className="truncate">{children}</span>
        {!!count && <span className={cx('num', css.count)}>{count}</span>}
      </div>
    </li>
  );
}

const icon = (Icon: LucideIcon): ReactNode => <Icon size={15} strokeWidth={1.75} aria-hidden />;

/** What the choices lead to: one lobe for each area, and the folders as they will be on disk. */
export function Preview({ name, path, folders, areas, notes, near }: Props) {
  // Colours and lobes never change here, only names do, so the brain is worked out from the notes alone.
  const data = useMemo(() => brainOf(notes, areas), [notes]);
  const inside = (id: AreaId): number => notes.filter((note) => note.area === id).length;
  return (
    <aside className={css.preview} aria-label="What will be created">
      <Suspense fallback={<div className={css.brain} />}>
        <BrainCanvas className={css.brain} data={data} label="A brain with one lobe for each area" highlight={areas.find((area) => area.id === near)?.region} labels="none" spin interactive={false} />
      </Suspense>
      <div className={css.tree}>
        <h2 className="truncate">{name}</h2>
        <p className={css.path}>{path}</p>
        <ul>
          <Line icon={icon(FileText)} shown={notes.length > 0}>
            Start here
          </Line>
          <Line icon={icon(Inbox)}>{folders.inbox}</Line>
          <Line icon={icon(CalendarDays)}>{folders.daily}</Line>
          {areas.map((area) => (
            <Line key={area.id} icon={<Dot hue={area.hue} />} count={inside(area.id)} shown={area.on} near={near === area.id}>
              {area.name || ' '}
            </Line>
          ))}
          <Line icon={icon(LayoutTemplate)} count={notes.filter((note) => inFolder(note.path, 'Templates')).length}>
            {folders.templates}
          </Line>
          <Line icon={icon(Paperclip)}>{folders.files}</Line>
        </ul>
      </div>
    </aside>
  );
}
