import { indentLess, indentMore } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import { cellStart } from './pointer.ts';

/** Puts marks such as ** around the selection or the word at the cursor, or takes them away again. */
export const toggleMark =
  (mark: string): Command =>
  ({ state, dispatch }) => {
    const size = mark.length;
    const change = state.changeByRange((range) => {
      const word = range.empty ? state.wordAt(range.head) : null;
      let { from, to } = word ?? range;
      const text = state.sliceDoc(from, to);
      // Spaces at the ends stay outside: "** word **" is not bold.
      from += text.length - text.trimStart().length;
      to = Math.max(from, to - (text.length - text.trimEnd().length));
      const inside = state.sliceDoc(from, to);
      const around = state.sliceDoc(from - size, from) === mark && state.sliceDoc(to, to + size) === mark;
      // One star inside two is bold, not italic.
      const other = size === 1 && state.sliceDoc(from - 2, from) === mark.repeat(2) && state.sliceDoc(from - 3, from) !== mark.repeat(3);
      if (around && !other) {
        return {
          changes: [{ from: from - size, to: from }, { from: to, to: to + size }],
          range: EditorSelection.range(range.anchor - size, range.head - size),
        };
      }
      if (inside.length > 2 * size && inside.startsWith(mark) && inside.endsWith(mark)) {
        return { changes: [{ from, to: from + size }, { from: to - size, to }], range: EditorSelection.range(from, to - 2 * size) };
      }
      return {
        changes: [{ from, insert: mark }, { from: to, insert: mark }],
        range: word || range.empty ? EditorSelection.cursor(range.head + size) : EditorSelection.range(from + size, to + size),
      };
    });
    dispatch(state.update(change, { userEvent: 'input.format', scrollIntoView: true }));
    return true;
  };

/** [words](|) around the selection. The cursor goes where something is missing. */
const insertLink: Command = ({ state, dispatch }) => {
  const { from, to } = state.selection.main;
  const text = state.sliceDoc(from, to);
  const isAddress = /^(?:https?:\/\/|www\.)\S+$/.test(text);
  const insert = isAddress ? `[](${text})` : `[${text}]()`;
  dispatch(state.update({ changes: { from, to, insert }, selection: { anchor: from + (isAddress || !text ? 1 : insert.length - 1) }, userEvent: 'input.format', scrollIntoView: true }));
  return true;
};

const nodeAt = (state: EditorState, names: RegExp): boolean => {
  for (let node = syntaxTree(state).resolveInner(state.selection.main.head, -1); node.parent; node = node.parent) if (names.test(node.name)) return true;
  return false;
};

/** Goes to the next or previous cell. After the last one it adds a row. */
function moveCell(view: EditorView, back: boolean): boolean {
  const { state } = view;
  if (!nodeAt(state, /^Table$/)) return false;
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const cells = (text: string): number => text.replace(/\\\|/g, '  ').replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').length;
  const count = cells(line.text);
  const before = line.text.slice(0, head - line.from).replace(/\\\|/g, '  ').replace(/^\s*\|/, '');
  let cell = before.split('|').length - 1 + (back ? -1 : 1);
  let { number } = line;
  const isRow = (n: number): boolean => n >= 1 && n <= state.doc.lines && state.doc.line(n).text.includes('|');
  const isRule = (n: number): boolean => /^[\s|:-]+$/.test(state.doc.line(n).text) && state.doc.line(n).text.includes('-');
  if (cell >= count || cell < 0) {
    number += back ? -1 : 1;
    if (isRow(number) && isRule(number)) number += back ? -1 : 1;
    if (!isRow(number)) {
      if (back) return true;
      const row = `\n|${'  |'.repeat(count)}`;
      view.dispatch({ changes: { from: line.to, insert: row }, selection: { anchor: line.to + 3 }, userEvent: 'input', scrollIntoView: true });
      return true;
    }
    cell = back ? cells(state.doc.line(number).text) - 1 : 0;
  }
  const row = state.doc.line(number);
  const start = row.from + Math.min(cellStart(row.text, cell), row.length);
  const end = row.text.slice(start - row.from).search(/\s*(?<!\\)\|/);
  view.dispatch({ selection: EditorSelection.single(start, end < 0 ? row.to : start + end), userEvent: 'select', scrollIntoView: true });
  return true;
}

/** Tab does what fits the place. In plain text it moves on to the next control, as everywhere else. */
const tab =
  (back: boolean): Command =>
  (view) => {
    const { state } = view;
    if (moveCell(view, back)) return true;
    const inList = state.selection.ranges.some((range) => /^[\s>]*(?:[-*+]|\d+[.)])\s/.test(state.doc.lineAt(range.head).text));
    if (inList || nodeAt(state, /^(?:FencedCode|CodeBlock)$/)) return (back ? indentLess : indentMore)(view);
    return false;
  };

const WRAPS = '*_~=`"';

export const formatting: Extension = [
  // Quotes are left alone: "don't" and "Ana's" need only one.
  Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{'] } }])),
  // Typing a mark over selected words puts it around them instead of replacing them.
  EditorView.inputHandler.of((view, _from, _to, text) => {
    const { state } = view;
    if (text.length !== 1 || !WRAPS.includes(text) || state.selection.ranges.some((range) => range.empty)) return false;
    view.dispatch(
      state.changeByRange(({ from, to }) => ({ changes: [{ from, insert: text }, { from: to, insert: text }], range: EditorSelection.range(from + 1, to + 1) })),
      { userEvent: 'input.format', scrollIntoView: true },
    );
    return true;
  }),
  keymap.of([
    { key: 'Mod-b', run: toggleMark('**'), preventDefault: true },
    { key: 'Mod-i', run: toggleMark('*'), preventDefault: true },
    { key: 'Mod-l', run: insertLink, preventDefault: true },
    { key: 'Tab', run: tab(false), shift: tab(true) },
  ]),
];
