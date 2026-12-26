import { X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import type { NoteMeta, NotePath } from '../../../../shared/types.ts';
import { cx } from '../../../lib/cx.ts';
import { shortDate } from '../../../lib/time.ts';
import { isTemplate, useNote, useSettings } from '../../../store/vault.ts';
import { IconButton, TimeAgo } from '../../../ui/index.ts';
import type { Session } from '../session.ts';
import { Backlinks } from './Backlinks.tsx';
import { Mentions } from './Mentions.tsx';
import { Optional } from './Optional.tsx';
import { Outline } from './Outline.tsx';
import css from './panel.module.css';

const MiniBrain = lazy(() => import('../../brain/MiniBrain.tsx'));

interface SidePanelProps {
  session: Session;
  path: NotePath;
  /** Lies over the text, on narrow screens. */
  over: boolean;
  onClose: () => void;
}

/** What surrounds the note: its place in the brain, the notes that point here, and its outline. */
export function SidePanel({ session, path, over, onClose }: SidePanelProps) {
  const note = useNote(path);
  const settings = useSettings();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!over) return;
    const before = document.activeElement;
    panel.current?.focus();
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    addEventListener('keydown', close);
    return () => {
      removeEventListener('keydown', close);
      if (before instanceof HTMLElement && (document.activeElement === document.body || panel.current?.contains(document.activeElement))) before.focus();
    };
  }, [over, onClose]);

  return (
    <>
      {over && <div className={css.scrim} onClick={onClose} />}
      <aside ref={panel} id="side-panel" tabIndex={-1} aria-label="About this note" className={cx(css.panel, over && css.over)}>
        {over && <IconButton label="Close the side panel" icon={X} className={css.close} onClick={onClose} />}
        {note && (
          <>
            {!isTemplate(path, settings) && (
              <Optional key={`brain ${path}`}>
                <div className={css.brain}>
                  <Suspense fallback={null}>
                    <MiniBrain path={path} />
                  </Suspense>
                </div>
              </Optional>
            )}
            <Backlinks key={`links ${path}`} path={path} />
            <Mentions key={`mentions ${path}`} note={note} />
            <Outline note={note} session={session} onGo={() => over && onClose()} />
            <Facts note={note} />
          </>
        )}
      </aside>
    </>
  );
}

function Facts({ note }: { note: NoteMeta }) {
  return (
    <dl className={css.facts}>
      <dt>Words</dt>
      <dd className="num">{note.words.toLocaleString('en-GB')}</dd>
      <dt>Created</dt>
      <dd>{shortDate(note.created)}</dd>
      <dt>Edited</dt>
      <dd>
        <TimeAgo time={note.modified} />
      </dd>
      <dt>Folder</dt>
      <dd className="truncate" title={note.folder || undefined}>
        {note.folder || 'Top folder'}
      </dd>
    </dl>
  );
}
