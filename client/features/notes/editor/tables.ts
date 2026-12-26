import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import type { Session } from '../session.ts';
import { refresh, revealing, touched } from './reveal.ts';
import { PageWidget } from './widgets.ts';

/** Tables are drawn as tables until the cursor goes in. Only those that stand on their own, not inside lists or quotes. */
export const showsTable = (state: EditorState, from: number, to: number, parent: SyntaxNode | null): boolean =>
  parent?.name === 'Document' && !touched(state, from, to) && state.doc.lineAt(from).from === from;

function draw(state: EditorState, path: string): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name === 'Document') return true;
      if (ref.name === 'Table' && showsTable(state, ref.from, ref.to, ref.node.parent)) {
        ranges.push(Decoration.replace({ widget: new PageWidget(state.doc.sliceString(ref.from, ref.to), path, 'cm-table'), block: true }).range(ref.from, ref.to));
      }
      return false;
    },
  });
  return Decoration.set(ranges);
}

/** Block widgets change the height of the page, so the editor wants them in a field instead of the preview plugin. */
export const tables = (session: Session): Extension => {
  const field = StateField.define<DecorationSet>({
    create: (state) => draw(state, session.path),
    update(drawn, transaction) {
      const { startState, state, docChanged, selection, effects } = transaction;
      const same = !docChanged && !selection && syntaxTree(startState) === syntaxTree(state) && revealing(startState) === revealing(state) && !effects.some((effect) => effect.is(refresh));
      return same ? drawn : draw(state, session.path);
    },
    provide: (self) => EditorView.decorations.from(self),
  });
  return field;
};
