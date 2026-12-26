import { useMemo } from 'react';
import { isOpen, worstFirst } from '../../../shared/defects.ts';
import { nextPayment, soonestFirst } from '../../../shared/subscriptions.ts';
import type { AreaId } from '../../../shared/types.ts';
import { dueLabel } from '../../lib/time.ts';
import { SEVERITY } from '../../store/defects.ts';
import { useDefects, useSubscriptions } from '../../store/records.ts';
import { DEFECTS_VIEW, useKind } from '../../store/workspaces.ts';
import { A, NoteLink } from '../../ui/index.ts';
import css from './company.module.css';
import { Part } from './Part.tsx';

const FEW = 4;

/** What is wrong in this area, the worst first. */
export function OpenDefects({ area }: { area: AreaId }) {
  const all = useDefects();
  const kind = useKind();
  const own = useMemo(() => all.filter((defect) => defect.area === area && isOpen(defect)).sort(worstFirst), [all, area]);
  if (!own.length) return null;
  return (
    <Part title={DEFECTS_VIEW[kind]} side={own.length}>
      <ul>
        {own.slice(0, FEW).map(({ path, severity }) => (
          <li key={path} className={css.line}>
            <NoteLink path={path} className="truncate" />
            <span>{SEVERITY[severity]}</span>
          </li>
        ))}
      </ul>
      <A to={{ view: 'defects' }} className={css.go}>
        See all of them
      </A>
    </Part>
  );
}

/** What this area pays next. */
export function NextPayments({ area, today }: { area: AreaId; today: string }) {
  const all = useSubscriptions();
  const own = useMemo(() => all.filter((sub) => sub.area === area && sub.status !== 'cancelled').sort(soonestFirst(today)), [all, area, today]);
  if (!own.length) return null;
  return (
    <Part title="Subscriptions" side={own.length}>
      <ul>
        {own.slice(0, FEW).map((sub) => {
          const due = nextPayment(sub, today);
          return (
            <li key={sub.path} className={css.line}>
              <NoteLink path={sub.path} className="truncate" />
              <span>{due ? dueLabel(due, today) : 'No date'}</span>
            </li>
          );
        })}
      </ul>
      <A to={{ view: 'subscriptions' }} className={css.go}>
        See what is paid next
      </A>
    </Part>
  );
}
