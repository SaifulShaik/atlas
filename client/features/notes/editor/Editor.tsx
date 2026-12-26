import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNotes, useSettings } from '../../../store/vault.ts';
import { lineReadInEditor, placeInEditor, placeOfJump, places, scrollerOf, showInEditor, useReadingLine } from '../place.ts';
import type { Session } from '../session.ts';
import { useJump } from '../useJump.ts';
import css from './editor.module.css';
import '../marks.css';
import { frontField, frontLines } from './front.ts';
import { flash, refresh } from './reveal.ts';
import { applySettings, placeBars } from './setup.ts';

/** One editor that switches between notes. Each session keeps its own text and undo history. */
export function Editor({ session }: { session: Session }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const { editor, remoteImages } = useSettings();
  const notes = useNotes();

  useLayoutEffect(() => {
    const current = (view.current ??= new EditorView({ parent: host.current! }));
    const page = scrollerOf(host.current!);
    session.attach(current);
    applySettings(current, editor);
    placeBars(current, page.querySelector<HTMLElement>('[data-bars]')!);
    showInEditor(current, page, places.get(session.path) ?? { line: 1, offset: 0, top: 0 });

    const remember = (): void => {
      places.set(session.path, placeInEditor(current, page));
      useReadingLine.setState({ line: lineReadInEditor(current, page, frontLines(current.state.field(frontField))) });
    };
    let frame = requestAnimationFrame(remember);
    const onScroll = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(remember);
    };
    page.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      page.removeEventListener('scroll', onScroll);
      session.detach();
    };
  }, [session]);

  // The address can point to a line of the file.
  useJump(session, (wanted) => {
    const editor = view.current!;
    const { doc } = editor.state;
    const line = doc.line(Math.max(1, Math.min(doc.lines, wanted - frontLines(editor.state.field(frontField)))));
    editor.dispatch({ selection: { anchor: line.from }, effects: flash.of(line.from) });
    places.set(session.path, placeOfJump(line.number));
    showInEditor(editor, scrollerOf(host.current!), placeOfJump(line.number));
  });

  // Runs after the clean-up above, so the session has its text back before the editor goes.
  useLayoutEffect(
    () => () => {
      view.current?.destroy();
      view.current = null;
    },
    [],
  );

  useEffect(() => {
    if (view.current) applySettings(view.current, editor);
  }, [editor]);

  // Links and pictures also depend on what is outside this note.
  useEffect(() => view.current?.dispatch({ effects: refresh.of(null) }), [notes, remoteImages]);

  return <div ref={host} className={css.editor} />;
}
