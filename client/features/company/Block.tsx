import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { nextUp, type AreaFacts } from '../../../shared/company.ts';
import { isOpen } from '../../../shared/defects.ts';
import { useDefects } from '../../store/records.ts';
import { defectCount, useKind } from '../../store/workspaces.ts';
import { go } from '../../app/router.ts';
import { cx } from '../../lib/cx.ts';
import { A, areaColor, Dot, IconButton, NoteLink } from '../../ui/index.ts';
import css from './company.module.css';
import { Due } from './TaskLine.tsx';
import { stateOf } from './words.ts';

interface BlockProps {
  facts: AreaFacts;
  today: string;
  /** "small" steps back while another area is open. */
  look: 'normal' | 'small' | 'open';
  /** How many next things there is room for. */
  room: number;
  /** What an open area shows. */
  children?: ReactNode;
}

/** One area: its name, how it is doing and what is next. */
export function Block({ facts, today, look, room, children }: BlockProps) {
  const { area, late, changed } = facts;
  const kind = useKind();
  const wrong = useDefects().filter((defect) => defect.area === area.id && isOpen(defect)).length;
  const open = look === 'open';
  return (
    <div role="listitem" className={cx(css.block, css[look])} data-open={open ? '' : undefined}>
      <div className={css.head}>
        <h3 data-port={area.region}>
          <A to={open ? { view: 'company' } : { view: 'company', area: area.id }} data-area={area.id} aria-expanded={open}>
            {/* A ring instead of a dot: nothing changed here in the last seven days. */}
            <Dot hue={area.hue} style={changed ? undefined : { background: 'none', boxShadow: `inset 0 0 0 1.5px ${areaColor(area.hue)}` }} />
            <span className="truncate">{area.name}</span>
          </A>
          {wrong > 0 && (
            <span className={cx(css.count, css.wrong)}>
              <i aria-hidden />
              {defectCount(wrong, kind)}
            </span>
          )}
          {late.length > 0 && <span className={cx(css.count, css.late)}>{late.length} late</span>}
        </h3>
        {open && <IconButton label="Back to all areas" icon={X} keys="escape" size="small" onClick={() => go({ view: 'company' })} />}
      </div>
      {look === 'normal' && (
        <>
          <p className={css.state}>{stateOf(facts, today)}</p>
          <ul className={css.next} aria-label={`Next in ${area.name}`}>
            {nextUp(facts, room).map((task) => (
              <li key={task.id}>
                <NoteLink path={task.path} line={task.line} className="truncate">
                  {task.text}
                </NoteLink>
                {task.due && <Due day={task.due} today={today} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {children}
    </div>
  );
}
