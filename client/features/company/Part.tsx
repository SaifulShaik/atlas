import type { ReactNode } from 'react';
import css from './company.module.css';

/** One titled part of an open area. */
export function Part({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className={css.part} aria-label={title}>
      <h4>
        {title}
        {side && <span className={css.count}>{side}</span>}
      </h4>
      {children}
    </section>
  );
}
