import { lazy, Suspense, useMemo } from 'react';
import { Skeleton } from '../../ui/index.ts';
import { withoutRemoteImages } from './draft.ts';
import css from './review.module.css';

const Markdown = lazy(() => import('../notes/Markdown.tsx'));

/** A draft as a finished page. Loads nothing from the web, and its boxes cannot be ticked: it is not a note yet. */
export function Reading({ content }: { content: string }) {
  const source = useMemo(() => withoutRemoteImages(content), [content]);
  return (
    <div className={css.reading}>
      <Suspense fallback={<Skeleton lines={6} />}>
        <Markdown source={source} />
      </Suspense>
    </div>
  );
}
