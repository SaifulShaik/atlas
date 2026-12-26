import { closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, SearchQuery, selectNextOccurrence, setSearchQuery } from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { keymap, type EditorView, type Panel } from '@codemirror/view';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { el } from '../markdown.ts';

/** Counting stops here, so that a single letter in a long note stays quick. */
const MOST = 999;

/** "3 of 12" for the match that is selected. */
function countOf(view: EditorView): string {
  const query = getSearchQuery(view.state);
  if (!query.search) return '';
  const { from, to } = view.state.selection.main;
  const cursor = query.getCursor(view.state);
  let all = 0;
  let at = 0;
  for (let next = cursor.next(); !next.done && all < MOST; next = cursor.next()) {
    all++;
    if (next.value.from === from && next.value.to === to) at = all;
  }
  if (!all) return 'Nothing found';
  const total = all === MOST ? `${MOST}+` : String(all);
  return at ? `${at} of ${total}` : `${total} found`;
}

function iconButton(label: string, icon: typeof X, run: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', title: label, ariaLabel: label });
  createRoot(button).render(createElement(icon, { size: 16, strokeWidth: 1.75, 'aria-hidden': true }));
  button.addEventListener('click', run);
  return button;
}

/** The bar for finding and replacing inside one note. */
function findBar(view: EditorView): Panel {
  const { search: words, replace } = getSearchQuery(view.state);
  const find = el('input', { type: 'text', value: words, placeholder: 'Find in this note', ariaLabel: 'Find in this note', spellcheck: false });
  find.setAttribute('main-field', 'true');
  const other = el('input', { type: 'text', value: replace, placeholder: 'Replace with', ariaLabel: 'Replace with', spellcheck: false });
  const count = el('span', { className: 'cm-find-count', role: 'status' }, countOf(view));
  const second = el('div', { hidden: true }, other);
  const more = iconButton('Replace', Replace, () => {
    second.hidden = !second.hidden;
    more.ariaExpanded = String(!second.hidden);
    (second.hidden ? find : other).focus();
  });
  more.ariaExpanded = 'false';

  const button = (label: string, run: () => void): HTMLButtonElement => {
    const one = el('button', { type: 'button', className: 'cm-find-word' }, label);
    one.addEventListener('click', run);
    return one;
  };
  second.append(button('Replace', () => replaceNext(view)), button('Replace all', () => replaceAll(view)));

  const ask = (): void => {
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: find.value, replace: other.value, literal: true })) });
  };
  const close = (): void => {
    closeSearchPanel(view);
    view.focus();
  };
  find.addEventListener('input', () => {
    ask();
    const query = getSearchQuery(view.state);
    if (!query.valid) return;
    // The first match from where the search began. findNext() would select the words in the field, and the next letter would replace them.
    const { from } = view.state.selection.main;
    let match = query.getCursor(view.state, from).next();
    if (match.done) match = query.getCursor(view.state).next();
    if (!match.done) view.dispatch({ selection: { anchor: match.value.from, head: match.value.to }, scrollIntoView: true, userEvent: 'select.search' });
  });
  other.addEventListener('input', ask);

  const dom = el(
    'div',
    { className: 'cm-find', role: 'search', ariaLabel: 'Find in this note' },
    el('div', {}, find, count, iconButton('Previous match', ChevronUp, () => findPrevious(view)), iconButton('Next match', ChevronDown, () => findNext(view)), more, iconButton('Close', X, close)),
    second,
  );
  dom.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') close();
    else if (event.key === 'Enter' && event.target === find) (event.shiftKey ? findPrevious : findNext)(view);
    else if (event.key === 'Enter' && event.target === other) replaceNext(view);
    else if (event.key.toLowerCase() === 'f' && (event.metaKey || event.ctrlKey)) find.select();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    dom,
    top: true,
    mount: () => find.select(),
    update(update) {
      const query = getSearchQuery(update.state);
      if (query.search !== find.value && document.activeElement !== find) find.value = query.search;
      if (update.docChanged || update.selectionSet || query !== getSearchQuery(update.startState)) count.textContent = countOf(view);
    },
  };
}

export const finding: Extension = [
  search({ top: true, literal: true, createPanel: findBar }),
  keymap.of([
    { key: 'Mod-f', run: openSearchPanel, preventDefault: true },
    { key: 'Mod-g', run: findNext, shift: findPrevious, preventDefault: true },
    { key: 'F3', run: findNext, shift: findPrevious, preventDefault: true },
    { key: 'Mod-d', run: selectNextOccurrence, preventDefault: true },
    { key: 'Escape', run: closeSearchPanel },
  ]),
];
