import { useLayoutEffect, useRef } from 'react';
import { frontLines } from './editor/front.ts';
import Markdown from './Markdown.tsx';
import { blockAt, lineReadInPage, placeInPage, placeOfJump, places, scrollerOf, showInPage, useReadingLine } from './place.ts';
import { useInfo, type Session } from './session.ts';
import { useJump } from './useJump.ts';

/** The finished page of an open note. It keeps the spot when people switch between reading and editing. */
export function Reading({ session }: { session: Session }) {
  const page = useRef<HTMLDivElement>(null);
  const front = useInfo(session, (info) => info.front);
  useInfo(session, (info) => info.edits);

  useLayoutEffect(() => {
    const view = scrollerOf(page.current!);
    const before = frontLines(front);
    showInPage(page.current!, view, places.get(session.path) ?? { line: 1, offset: 0, top: 0 }, before);
    const remember = (): void => {
      places.set(session.path, placeInPage(page.current!, view, before));
      useReadingLine.setState({ line: lineReadInPage(page.current!, view) });
    };
    let frame = requestAnimationFrame(remember);
    const onScroll = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(remember);
    };
    view.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener('scroll', onScroll);
    };
  }, [session]);

  // The address can point to a line of the file.
  useJump(session, (line) => {
    const before = frontLines(front);
    const place = placeOfJump(Math.max(1, line - before));
    places.set(session.path, place);
    showInPage(page.current!, scrollerOf(page.current!), place, before);
    blockAt(page.current!, line)?.animate([{ background: 'var(--pressed)' }, { background: 'var(--pressed)', offset: 0.3 }, { background: 'transparent' }], 1600);
  });

  return (
    <div ref={page}>
      <Markdown source={session.text} path={session.path} />
    </div>
  );
}
