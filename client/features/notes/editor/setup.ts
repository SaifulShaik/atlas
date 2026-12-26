import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { indentUnit } from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { drawSelection, dropCursor, EditorView, keymap, panels, placeholder } from '@codemirror/view';
import { GFM } from '@lezer/markdown';
import type { Settings } from '../../../../shared/types.ts';
import { useVault } from '../../../store/vault.ts';
import type { Session } from '../session.ts';
import { completing } from './complete.ts';
import { finding } from './find.ts';
import { formatting } from './formatting.ts';
import { front } from './front.ts';
import { openLinkHere, pointer } from './pointer.ts';
import { preview } from './preview.ts';
import { reveal } from './reveal.ts';
import { atlasSyntax } from './syntax.ts';
import { tables } from './tables.ts';
import { uploads } from './uploads.ts';
import { toggleTask } from './widgets.ts';

const spelling = new Compartment();
const bars = new Compartment();
/** Tab indents already. Elsewhere these keys go back and forward or change the tab. */
const TAB_KEYS = new Set<string | undefined>(['Mod-[', 'Mod-]']);

const spellcheck = (on: boolean): Extension => EditorView.contentAttributes.of({ spellcheck: String(on), autocorrect: on ? 'on' : 'off', autocapitalize: 'sentences' });

/** Applies settings that change while the editor is open. */
export const applySettings = (view: EditorView, { spellcheck: on }: Settings['editor']): void => view.dispatch({ effects: spelling.reconfigure(spellcheck(on)) });

/** The find bar floats over the note instead of scrolling away with the text. */
export const placeBars = (view: EditorView, topContainer: HTMLElement): void => view.dispatch({ effects: bars.reconfigure(panels({ topContainer })) });

/** Everything the editor can do, for one note. */
export function makeState(session: Session, body: string, properties: string): EditorState {
  return EditorState.create({
    doc: body,
    extensions: [
      front(properties),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': 'Text of the note' }),
      spelling.of(spellcheck(useVault.getState().settings.editor.spellcheck)),
      placeholder('Write, or press / to add something'),
      indentUnit.of(/^\t+(?:[-*+]|\d+[.)]) /m.test(body) ? '\t' : '  '),
      markdown({ extensions: [GFM, atlasSyntax], completeHTMLTags: false, addKeymap: false }),
      reveal,
      preview(session),
      tables(session),
      pointer(session),
      completing(session),
      uploads(session),
      bars.of([]),
      finding,
      formatting,
      closeBrackets(),
      keymap.of([
        { key: 'Mod-Enter', run: (view) => openLinkHere(view, session, false) || toggleTask(view, view.state.selection.main.head), shift: (view) => openLinkHere(view, session, true) },
        { key: 'Alt-Enter', run: (view) => openLinkHere(view, session, false), shift: (view) => openLinkHere(view, session, true) },
      ]),
      keymap.of([...markdownKeymap, ...closeBracketsKeymap, ...historyKeymap, ...defaultKeymap.filter(({ key }) => !TAB_KEYS.has(key))]),
      EditorView.scrollMargins.of(() => ({ top: 48, bottom: 96 })),
      EditorView.updateListener.of((update) => session.noticed(update.transactions)),
      EditorView.domEventHandlers({ blur: () => session.flush() }),
    ],
  });
}
