import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { load, store } from '../../../lib/storage.ts';
import css from './panel.module.css';

const closed = (): string[] => load<string[]>('panel-closed', []);

/** A part of the side panel that stays closed once someone closed it. */
export function Fold({ id, title, count, children }: { id: string; title: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(() => !closed().includes(id));
  const body = useId();
  const toggle = (): void => {
    store('panel-closed', open ? [...closed(), id] : closed().filter((other) => other !== id));
    setOpen(!open);
  };
  return (
    <section className={css.fold} aria-label={title}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={open ? body : undefined} onClick={toggle}>
          <span>{title}</span>
          {count !== undefined && <span className={css.count}>{count}</span>}
          <ChevronRight size={14} strokeWidth={1.75} aria-hidden />
        </button>
      </h2>
      {open && (
        <div id={body} className={css.inside}>
          {children}
        </div>
      )}
    </section>
  );
}
