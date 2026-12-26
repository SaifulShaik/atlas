import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { splitFrontMatter } from '../../../shared/parse.ts';
import { currentRoute, useRoute } from '../../app/router.ts';
import { useNote, useSettings } from '../../store/vault.ts';
import { AreaDot, place } from '../../ui/index.ts';
import css from './linkPreview.module.css';
import type Markdown from './Markdown.tsx';
import { readText } from './texts.ts';

const LINKS = 'a[data-note], .cm-content [data-note]';
const REST = 400;
/** Moving through a page with Tab should not open a card at every link. */
const FOCUS_REST = 1000;
/** Time to get from the link to the card. */
const GRACE = 180;
const MOST_LINES = 24;
const MOST_LETTERS = 1200;

interface Shown {
  path: NotePath;
  text: string;
  anchor: DOMRect;
  Text: typeof Markdown;
}

/** The first part of a note, or the part from the linked heading on. */
function firstPart(content: string, line: number | null): string {
  const lines = line ? content.split(/\r?\n/).slice(line - 1) : splitFrontMatter(content).body.trimStart().split(/\r?\n/);
  let length = 0;
  let end = 0;
  while (end < lines.length && end < MOST_LINES && length < MOST_LETTERS) length += lines[end++]!.length + 1;
  return lines.slice(0, end).join('\n').trim();
}

/** A link can run over two lines. The card belongs to the part under the pointer. */
function partAt(link: Element, x: number, y: number): DOMRect {
  const parts = [...link.getClientRects()];
  return parts.find((part) => x >= part.left - 1 && x <= part.right + 1 && y >= part.top - 1 && y <= part.bottom + 1) ?? parts[0] ?? link.getBoundingClientRect();
}

/** Shows a short preview when the pointer rests on a link to a note (a[data-note]). Mounted once. */
export default function LinkPreview() {
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const route = useRoute();

  useEffect(() => setShown(null), [route]);

  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    /** Counts up, so that a slow answer for an earlier link is not shown. */
    let turn = 0;

    const close = (): void => {
      clearTimeout(timer);
      turn++;
      current = null;
      setShown(null);
    };
    const wait = (link: HTMLElement, rest: number, anchor: () => DOMRect): void => {
      clearTimeout(timer);
      current = link;
      const mine = ++turn;
      timer = window.setTimeout(async () => {
        const { note: path, to } = link.dataset;
        const here = currentRoute();
        if (!path || (here.view === 'note' && here.path === path && !to)) return;
        // What turns notes into pages is large, so it only arrives with the first card.
        const [content, part] = await Promise.all([readText(path), import('./Markdown.tsx').catch(() => null)]);
        if (content !== null && part && mine === turn && link.isConnected) setShown({ path, text: firstPart(content, to ? Number(to) : null), anchor: anchor(), Text: part.default });
      }, rest);
    };
    const linkOf = (target: EventTarget | null): HTMLElement | null => (target instanceof Element && !card.current?.contains(target) ? target.closest<HTMLElement>(LINKS) : null);

    const onOver = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || event.buttons) return;
      if (event.target instanceof Node && card.current?.contains(event.target)) return clearTimeout(timer);
      const link = linkOf(event.target);
      if (link && link === current) {
        // Back on the link before the card closed.
        if (card.current) clearTimeout(timer);
      } else if (link) {
        setShown(null);
        const { clientX, clientY } = event;
        wait(link, REST, () => partAt(link, clientX, clientY));
      } else if (current) {
        clearTimeout(timer);
        if (card.current) timer = window.setTimeout(close, GRACE);
        else close();
      }
    };
    const onFocus = (event: FocusEvent): void => {
      const link = linkOf(event.target);
      if (link?.matches(':focus-visible')) wait(link, FOCUS_REST, () => link.getBoundingClientRect());
    };
    const onFocusOut = (): void => {
      if (current === document.activeElement || current?.matches('a:not(:hover)')) close();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && card.current) event.stopPropagation();
      close();
    };
    const outside = (event: Event): void => {
      if (!(event.target instanceof Node && card.current?.contains(event.target))) close();
    };

    addEventListener('pointerover', onOver);
    addEventListener('focusin', onFocus);
    addEventListener('focusout', onFocusOut);
    addEventListener('keydown', onKey, true);
    addEventListener('pointerdown', outside, true);
    addEventListener('scroll', outside, true);
    document.documentElement.addEventListener('pointerleave', close);
    return () => {
      close();
      removeEventListener('pointerover', onOver);
      removeEventListener('focusin', onFocus);
      removeEventListener('focusout', onFocusOut);
      removeEventListener('keydown', onKey, true);
      removeEventListener('pointerdown', outside, true);
      removeEventListener('scroll', outside, true);
      document.documentElement.removeEventListener('pointerleave', close);
    };
  }, []);

  useLayoutEffect(() => {
    if (shown && card.current) place(shown.anchor, card.current, { gap: 6 });
  }, [shown]);

  return shown && <Card key={shown.path} shown={shown} card={card} />;
}

function Card({ shown: { path, text, Text }, card }: { shown: Shown; card: React.RefObject<HTMLDivElement | null> }) {
  const note = useNote(path);
  const { areas } = useSettings();
  if (!note) return null;
  const area = areas.find((one) => one.id === note.area);
  return (
    <div ref={card} role="tooltip" className={css.card}>
      <div className={css.head}>
        <strong className="truncate">{note.title}</strong>
        <span className={css.place}>
          <AreaDot id={note.area} />
          <span className="truncate">{area?.name ?? (note.folder || 'Top folder')}</span>
        </span>
      </div>
      {text ? <Text source={text} className={css.text} /> : <p className={css.empty}>This note is empty.</p>}
    </div>
  );
}
