import type { EditorSelection, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { APPLE } from '../../../lib/keys.ts';
import { follow } from '../links.ts';
import type { Session } from '../session.ts';
import { touched } from './reveal.ts';

const LINKS = '[data-note], [data-missing], [data-web], [data-tag]';

const linkUnder = (event: Event): HTMLElement | null => (event.target instanceof Element ? event.target.closest<HTMLElement>(LINKS) : null);

/** Opens links with a click, unless the cursor is already in them: then the click is for editing. */
export function pointer(session: Session): Extension {
  let press: { x: number; y: number; selection: EditorSelection; editing: boolean } | null = null;

  return EditorView.domEventHandlers({
    mousedown(event, view) {
      press = null;
      const link = linkUnder(event);
      if (link && (event.button === 0 || event.button === 1)) {
        const at = view.posAtDOM(link);
        press = { x: event.clientX, y: event.clientY, selection: view.state.selection, editing: touched(view.state, at, at + (link.textContent?.length ?? 0)) };
        // A middle click would start scrolling, and Cmd+click would add a second cursor.
        if (event.button === 1 || event.metaKey || (event.ctrlKey && !APPLE)) event.preventDefault();
        return event.defaultPrevented;
      }
      // A click on a drawn table puts the cursor into that cell.
      const cell = event.button === 0 && event.target instanceof Element ? event.target.closest<HTMLTableCellElement>('.cm-table td, .cm-table th') : null;
      if (!cell) return false;
      event.preventDefault();
      const table = cell.closest<HTMLElement>('.cm-table')!;
      const row = cell.closest('tr')!;
      // The line with the dashes is not on screen.
      const line = row.rowIndex + (row.rowIndex > 0 ? 1 : 0);
      const start = view.state.doc.lineAt(view.posAtDOM(table)).number;
      const { from, text } = view.state.doc.line(Math.min(start + line, view.state.doc.lines));
      view.dispatch({ selection: { anchor: from + cellStart(text, cell.cellIndex) }, userEvent: 'select.pointer' });
      view.focus();
      return true;
    },
    click(event, view) {
      const link = linkUnder(event);
      if (!link || !press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4 || event.shiftKey) return false;
      const { editing, selection } = press;
      const command = event.metaKey || (event.ctrlKey && !APPLE);
      // Tags are words of the text, so a plain click only puts the cursor there.
      if (!command && (editing || link.dataset.tag)) return false;
      event.preventDefault();
      view.dispatch({ selection });
      follow(link.dataset, session.path, command);
      return true;
    },
    auxclick(event) {
      const link = event.button === 1 ? linkUnder(event) : null;
      if (!link) return false;
      event.preventDefault();
      return follow(link.dataset, session.path, true);
    },
  });
}

/** Where the text of a cell starts in a line such as "| a | b |". */
export function cellStart(line: string, index: number): number {
  let cell = /^\s*\|/.test(line) ? -1 : 0;
  for (let i = 0; i <= line.length; i++) {
    if (cell === index && line[i] !== ' ') return i;
    if (line[i] === '\\') i++;
    else if (line[i] === '|') cell++;
  }
  return line.length;
}

/** Opens the link the cursor is in. */
export function openLinkHere(view: EditorView, session: Session, newTab: boolean): boolean {
  const { head } = view.state.selection.main;
  const { node } = view.domAtPos(head);
  const element = node instanceof Element ? node : node.parentElement;
  const link = element?.closest<HTMLElement>(LINKS);
  return link ? follow(link.dataset, session.path, newTab) : false;
}
