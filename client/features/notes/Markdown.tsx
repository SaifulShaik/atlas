import '@fontsource-variable/instrument-sans/wght-italic.css';
import { useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import type { NotePath } from '../../../shared/types.ts';
import { cx } from '../../lib/cx.ts';
import { changeTask } from '../../store/actions.ts';
import { useGraph, useNotes, useSettings, useVault } from '../../store/vault.ts';
import { follow } from './links.ts';
import css from './markdown.module.css';
import './marks.css';
import { embeddedNotes, renderMarkdown, showMissing } from './markdown.ts';
import { useTexts } from './texts.ts';

interface MarkdownProps {
  source: string;
  /** The note that holds the text. Links start from it, and its task boxes can be ticked. */
  path?: NotePath;
  /** Leaves out pictures from the web, whatever the settings allow. For text that notes from here may have gone into. */
  offline?: boolean;
  className?: string;
}

/** Markdown as a finished page. Safe for text from anywhere. */
export default function Markdown({ source, path, offline, className }: MarkdownProps) {
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef('');
  const notes = useNotes();
  const { resolve } = useGraph();
  const remoteImages = useSettings().remoteImages && !offline;
  const embedded = useMemo(() => embeddedNotes(source, path, resolve), [source, path, resolve]);
  const textOf = useTexts(embedded);
  const texts = embedded.map(textOf);

  useLayoutEffect(() => {
    const next = document.createElement('div');
    next.append(renderMarkdown(source, { path, notes, resolve, remoteImages, textOf }));
    // Notes change all the time. Leave the page alone when that makes no difference here.
    if (next.innerHTML === shown.current) return;
    shown.current = next.innerHTML;
    page.current!.replaceChildren(...next.childNodes);
  }, [source, path, notes, resolve, remoteImages, ...texts]);

  useEffect(() => {
    const box = page.current!;
    box.addEventListener('error', showMissing, true);
    return () => box.removeEventListener('error', showMissing, true);
  }, []);

  const open = (event: MouseEvent, newTab: boolean): void => {
    const link = (event.target as Element).closest<HTMLElement>('a');
    if (link && !event.shiftKey && !event.altKey && follow(link.dataset, path, newTab)) event.preventDefault();
  };

  const tick = async (box: HTMLInputElement): Promise<void> => {
    const { task, path: from = '' } = box.dataset;
    const found = useVault.getState().notes.get(from)?.tasks.find((one) => one.line === Number(task));
    if (!found || !(await changeTask(found, { done: box.checked }))) box.checked = !box.checked;
  };

  return (
    <div
      ref={page}
      data-page
      className={cx(css.page, className)}
      onClick={(event) => {
        // React does not report changes of boxes it did not make itself.
        if (event.target instanceof HTMLInputElement) void tick(event.target);
        else open(event, event.metaKey || event.ctrlKey);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) open(event, true);
      }}
      onKeyDown={(event) => {
        // A link to a missing note has no address, so the browser does not follow it on Enter.
        const { dataset } = event.target as HTMLElement;
        if (event.key === 'Enter' && dataset.missing !== undefined) follow(dataset, path, false);
      }}
    />
  );
}
