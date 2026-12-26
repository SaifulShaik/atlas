import { EditorView } from '@codemirror/view';
import { create } from 'zustand';
import type { NotePath } from '../../../shared/types.ts';

/** The spot on the page someone was looking at, so it can be found again in the editor and in the reading view. */
export interface Place {
  /** First visible line of the text, from 1, and how many pixels of it are scrolled out of sight. */
  line: number;
  offset: number;
  /** Set when the title is still in view: then the plain scroll position is exact. */
  top: number | null;
}

/** Where a line goes after a jump to it: near the top, with a little of what comes before. */
export const placeOfJump = (line: number): Place => ({ line, offset: -80, top: line === 1 ? 0 : null });

/** Remembered while the app is open, also for closed tabs, so going back returns to the same spot. */
export const places = new Map<NotePath, Place>();

/** Line of the file someone is reading, for the outline. */
export const useReadingLine = create<{ line: number }>()(() => ({ line: 1 }));

/**
 * Pixels below the top edge where the eye is. Near the end of the page this spot moves down,
 * so that the last headings get their turn too.
 */
function eye({ scrollTop, scrollHeight, clientHeight }: HTMLElement): number {
  const most = scrollHeight - clientHeight;
  return 110 + (most > 0 ? Math.max(0, clientHeight - 150) * (scrollTop / most) ** 10 : 0);
}

/** The element that scrolls the whole note. Found from inside, because it may not be mounted before its content is. */
export const scrollerOf = (element: Element): HTMLElement => element.closest<HTMLElement>('[data-scroller]')!;

/** Space the editor keeps free above the cursor when it scrolls. */
export const MARGIN_TOP = 48;

export function placeInEditor(view: EditorView, scroller: HTMLElement): Place {
  const height = scroller.getBoundingClientRect().top - view.documentTop;
  if (height <= 0) return { line: 1, offset: 0, top: scroller.scrollTop };
  const block = view.lineBlockAtHeight(height);
  return { line: view.state.doc.lineAt(block.from).number, offset: height - block.top, top: null };
}

/** `before` is the number of lines in the file above the text. */
export function lineReadInEditor(view: EditorView, scroller: HTMLElement, before: number): number {
  const height = scroller.getBoundingClientRect().top + eye(scroller) - view.documentTop;
  return height <= 0 ? before : before + view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number;
}

export function showInEditor(view: EditorView, scroller: HTMLElement, place: Place): void {
  if (place.top !== null) {
    scroller.scrollTop = place.top;
    return;
  }
  const { from } = view.state.doc.line(Math.min(place.line, view.state.doc.lines));
  view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: -place.offset - MARGIN_TOP }) });
}

const lineOf = (element: Element): number => Number((element as HTMLElement).dataset.line);

export function lineReadInPage(page: HTMLElement, scroller: HTMLElement): number {
  const at = scroller.getBoundingClientRect().top + eye(scroller);
  const block = [...page.querySelectorAll('[data-line]')].findLast((one) => one.getBoundingClientRect().top <= at);
  return block ? lineOf(block) : 0;
}

export function placeInPage(page: HTMLElement, scroller: HTMLElement, before: number): Place {
  const top = scroller.getBoundingClientRect().top;
  if (page.getBoundingClientRect().top >= top) return { line: 1, offset: 0, top: scroller.scrollTop };
  const blocks = [...page.querySelectorAll('[data-line]')];
  const first = blocks.find((block) => block.getBoundingClientRect().bottom > top) ?? blocks.at(-1);
  if (!first) return { line: 1, offset: 0, top: scroller.scrollTop };
  return { line: Math.max(1, lineOf(first) - before), offset: top - first.getBoundingClientRect().top, top: null };
}

/** The block of the reading view that holds a line of the file. */
export function blockAt(page: HTMLElement, line: number): HTMLElement | undefined {
  return [...page.querySelectorAll<HTMLElement>('[data-line]')].findLast((block) => lineOf(block) <= line);
}

export function showInPage(page: HTMLElement, scroller: HTMLElement, place: Place, before: number): void {
  if (place.top !== null) {
    scroller.scrollTop = place.top;
    return;
  }
  const block = blockAt(page, place.line + before);
  if (block) scroller.scrollTop += block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + Math.min(place.offset, block.offsetHeight);
}
