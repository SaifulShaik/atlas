import type { ReactNode } from 'react';
import type { Route } from '../app/router.ts';
import { cx } from '../lib/cx.ts';
import { A, NoteLink } from './Link.tsx';
import css from './page.module.css';

interface PageProps {
  title: string;
  /** One short sentence, only when the title is not enough. */
  intro?: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}

/** The frame of a scrolling view: title, actions, content. */
export function Page({ title, intro, actions, wide, children }: PageProps) {
  return (
    <div className={cx(css.page, wide && css.wide)}>
      <div className={css.inner}>
        <header className={css.head}>
          <div>
            <h1>{title}</h1>
            {intro && <p>{intro}</p>}
          </div>
          {actions && <div className={css.actions}>{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}

export function Section({ title, count, action, children, className }: { title: string; count?: number; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx(css.section, className)} aria-label={title}>
      <div className={css.sectionHead}>
        <h2>{title}</h2>
        {count !== undefined && <span className={css.count}>{count}</span>}
        {action}
      </div>
      {children}
    </section>
  );
}

export const Rows = ({ children, label }: { children: ReactNode; label?: string }) => (
  <ul className={css.rows} aria-label={label}>
    {children}
  </ul>
);

interface RowProps {
  title: ReactNode;
  detail?: ReactNode;
  /** Before the title: a checkbox, an icon or an area dot. */
  lead?: ReactNode;
  /** After the title: a date, a count or small buttons. */
  side?: ReactNode;
  /** Where the row leads. Give `note`, `to` or `onClick`, or none for a plain row. */
  note?: string;
  line?: number;
  to?: Route;
  onClick?: () => void;
  selected?: boolean;
  className?: string;
}

/** One line in a list. The whole row is the click target; controls inside it keep working. */
export function Row({ title, detail, lead, side, note, line, to, onClick, selected, className }: RowProps) {
  const text = (
    <>
      <span className={css.title}>{title}</span>
      {detail && <span className={css.detail}>{detail}</span>}
    </>
  );
  const current = selected ? 'true' : undefined;
  return (
    <li>
      <div className={cx(css.row, selected && css.selected, className)}>
        {lead && <span className={css.lead}>{lead}</span>}
        {note ? (
          <NoteLink path={note} line={line} className={css.main} aria-current={current}>
            {text}
          </NoteLink>
        ) : to ? (
          <A to={to} className={css.main} aria-current={current}>
            {text}
          </A>
        ) : onClick ? (
          <button type="button" className={css.main} aria-current={current} onClick={onClick}>
            {text}
          </button>
        ) : (
          <span className={css.main}>{text}</span>
        )}
        {side && <span className={css.side}>{side}</span>}
      </div>
    </li>
  );
}
