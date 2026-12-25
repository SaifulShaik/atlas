import { TriangleAlert } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { AreaId } from '../../shared/types.ts';
import { fullDate, timeAgo } from '../lib/time.ts';
import { useArea } from '../store/vault.ts';
import css from './bits.module.css';

/** CSS colour of an area step, for dots and lines. Never use it for text. */
export const areaColor = (hue: number | null | undefined): string => (hue == null ? 'var(--area-none)' : `var(--area-${hue})`);

export function Dot({ hue, style }: { hue: number | null | undefined; style?: CSSProperties }) {
  return <span className={css.dot} style={{ background: areaColor(hue), ...style }} aria-hidden />;
}

/** Colour dot of an area. Put the area's name next to it: colour alone is not enough. */
export function AreaDot({ id }: { id: AreaId | null }) {
  return <Dot hue={useArea(id)?.hue} />;
}

export function TimeAgo({ time, className }: { time: number; className?: string }) {
  return (
    <time className={className} dateTime={new Date(time).toISOString()} title={fullDate(time)}>
      {timeAgo(time)}
    </time>
  );
}

/** Says what belongs here and how to add the first one. */
export function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={css.empty}>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {actions && <div>{actions}</div>}
    </div>
  );
}

/** Grey lines in the shape of text that is still loading. */
export function Skeleton({ lines = 4, label = 'Loading' }: { lines?: number; label?: string }) {
  return (
    <div className={css.skeleton} role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} style={{ width: `${[92, 78, 85, 60][i % 4]}%`, animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

/** Something failed here. Says what happened and offers the way out. */
export function Problem({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={css.problem} role="alert">
      <TriangleAlert size={16} strokeWidth={1.75} aria-hidden />
      <p>{children}</p>
      {action}
    </div>
  );
}
