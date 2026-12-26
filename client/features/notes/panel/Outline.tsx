import { useEffect, useRef } from 'react';
import type { NoteMeta } from '../../../../shared/types.ts';
import { toHref } from '../../../app/router.ts';
import { openNote } from '../../../store/tabs.ts';
import { useReadingLine } from '../place.ts';
import type { Session } from '../session.ts';
import { Fold } from './Fold.tsx';
import css from './panel.module.css';

/** The headings of the note. The one being read is marked. */
export function Outline({ note, session, onGo }: { note: NoteMeta; session: Session; onGo: () => void }) {
  const { path, headings } = note;
  const at = useReadingLine(({ line }) => headings.findLastIndex((heading) => heading.line <= line));
  const list = useRef<HTMLUListElement>(null);

  // Long outlines keep the marked heading in sight, without moving the rest of the panel.
  useEffect(() => {
    const box = list.current;
    const item = box?.children[at] as HTMLElement | undefined;
    if (!box || !item) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop - 28;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = item.offsetTop + item.offsetHeight + 28 - box.clientHeight;
  }, [at]);

  if (!headings.length) return null;
  const top = Math.min(...headings.map(({ level }) => level));
  return (
    <Fold id="outline" title="Outline">
      <ul ref={list} className={css.outline}>
        {headings.map(({ level, text, line }, i) => (
          <li key={`${line}:${text}`}>
            <a
              href={toHref({ view: 'note', path, line })}
              aria-current={i === at ? 'location' : undefined}
              style={{ paddingLeft: `${0.5 + (level - top) * 0.875}rem` }}
              title={text}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                openNote(path, { line, replace: true });
                onGo();
                session.view?.focus();
              }}
            >
              {text}
            </a>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
