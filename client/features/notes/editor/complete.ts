import { acceptCompletion, autocompletion, pickedCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { Prec, type Extension } from '@codemirror/state';
import { keymap, type EditorView } from '@codemirror/view';
import type { NotePath } from '../../../../shared/types.ts';
import { inFolder, titleOf } from '../../../../shared/paths.ts';
import { today } from '../../../lib/time.ts';
import { createNote } from '../../../store/actions.ts';
import { toast } from '../../../store/ui.ts';
import { graphOf, useVault } from '../../../store/vault.ts';
import { el } from '../markdown.ts';
import { addProperty, readProperties } from '../../../../shared/properties.ts';
import type { Session } from '../session.ts';
import { readText } from '../texts.ts';
import { dayChoices, fillTemplate, headingChoices, INSERTS, noteChoices, tagChoices, wantedIn, type Choice } from './choices.ts';
import { frontField, setFront, splitFile } from './front.ts';

type Option = Completion & { choice: Choice };

/** Writes a choice in place of what was typed. A closing "]]" that is already there is used, not doubled. */
const write =
  (session: Session, choice: Choice, close: string) =>
  (view: EditorView, option: Completion, from: number, to: number): void => {
    const after = close && view.state.sliceDoc(to, to + close.length) === close ? close.length : 0;
    const insert = choice.text + close;
    view.dispatch({
      changes: { from, to: to + after, insert },
      selection: { anchor: from + insert.length },
      annotations: pickedCompletion.of(option),
      userEvent: 'input.complete',
      scrollIntoView: true,
    });
    if (choice.create) void createNote(choice.create.folder, choice.create.title, '', { open: false }).then((note) => note && session.path !== note.path && toast(`Created "${note.title}".`));
  };

const optionsOf = (choices: Choice[], session: Session, close: string): Option[] =>
  // The order is already right. Equal labels must not be merged: two notes can have the same name.
  choices.map((choice, i) => ({ label: choice.label, detail: choice.detail, choice, sortText: String(i).padStart(4, '0'), apply: write(session, choice, close) }));

/** Puts a template at the cursor. Its properties go to the top, as far as the note does not have them yet. */
export async function insertTemplate(session: Session, template: NotePath): Promise<void> {
  const text = await readText(template);
  const { state } = session;
  if (text === null || !state) {
    toast(`"${titleOf(template)}" could not be read.`, { kind: 'error' });
    return;
  }
  const { front, body } = splitFile(fillTemplate(text.replace(/\r\n?/g, '\n'), titleOf(session.path), new Date(), today()));
  let own = state.field(frontField);
  const have = readProperties(own);
  if (!have.problem) {
    for (const { name, kind, value } of readProperties(front).list) if (kind !== 'other' && !have.list.some((one) => one.name === name)) own = addProperty(own, name, value);
  }
  const { from, to } = state.selection.main;
  const insert = body.replace(/^\n+|\n+$/g, '');
  session.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, effects: own === state.field(frontField) ? [] : setFront.of(own), userEvent: 'input', scrollIntoView: true });
  session.view?.focus();
}

export function templates(): NotePath[] {
  const { notes, settings } = useVault.getState();
  return [...notes.keys()].filter((path) => inFolder(path, settings.folders.templates)).sort((a, b) => a.localeCompare(b));
}

/** The "/" menu: parts of a note, then templates. */
function insertOptions(session: Session, typed: string, ownLine: boolean): Completion[] {
  const wanted = typed.trim().toLowerCase();
  const fits = (label: string, words = ''): boolean => `${label} ${words}`.toLowerCase().split(' ').some((word) => word.startsWith(wanted)) || label.toLowerCase().includes(wanted);
  const parts = INSERTS.filter((one) => (ownLine || !one.block) && fits(one.label, one.words)).map(({ label, detail, text, cursor }, i) => ({
    label,
    detail,
    sortText: `a${String(i).padStart(3, '0')}`,
    apply: (view: EditorView, option: Completion, from: number, to: number) => {
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + (cursor ?? text.length) }, annotations: pickedCompletion.of(option), userEvent: 'input.complete', scrollIntoView: true });
      if (text === '[[' || text === 'due:') startCompletion(view);
    },
  }));
  const own = templates().filter((path) => path !== session.path && fits(titleOf(path), 'template'));
  return [
    ...parts,
    ...own.map((path, i) => ({
      label: titleOf(path),
      detail: 'Template',
      sortText: `b${String(i).padStart(3, '0')}`,
      apply: (view: EditorView, option: Completion, from: number, to: number) => {
        view.dispatch({ changes: { from, to }, annotations: pickedCompletion.of(option), userEvent: 'delete' });
        void insertTemplate(session, path);
      },
    })),
  ];
}

const inCode = ({ state, pos }: CompletionContext): boolean => {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent) if (/^(?:FencedCode|CodeBlock|InlineCode|HTMLBlock|CommentBlock)$/.test(node.name)) return true;
  return false;
};

function complete(session: Session, context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const wanted = wantedIn(before);
  if (!wanted || inCode(context)) return null;
  const { notes, settings } = useVault.getState();
  const { resolve } = graphOf(notes);
  const from = line.from + wanted.from;
  const { typed } = wanted;
  // Every key press asks again, because the ranking depends on all letters. `update` does it at once:
  // a list that waits for an answer lets Enter through, and that would break the line inside a link.
  const answer = (options: Completion[]): CompletionResult | null =>
    options.length ? { from, options, filter: false, update: (_result, _from, _to, next) => complete(session, next) } : null;
  switch (wanted.kind) {
    case 'note':
      return answer(optionsOf(noteChoices(typed, session.path, { notes, areas: settings.areas, templates: settings.folders.templates, resolve }), session, ']]'));
    case 'heading': {
      const path = wanted.target!.trim() ? resolve(wanted.target!, session.path) : session.path;
      return answer(optionsOf(headingChoices(typed, notes.get(path ?? '')), session, ']]'));
    }
    case 'tag':
      return answer(optionsOf(tagChoices(typed, notes.values()), session, ''));
    case 'day':
      // "due:" and a finished day need no list, unless someone asks for it.
      return /^\d{4}-\d{2}-\d{2}/.test(typed) && !context.explicit ? null : answer(optionsOf(dayChoices(typed, today()), session, ''));
    case 'insert':
      return answer(insertOptions(session, typed, !before.slice(0, wanted.from).trim()));
  }
}

/** The label with its matching letters marked, and the dot of the area in front. */
function labelOf(option: Completion): Node {
  const { choice } = option as Option;
  const box = el('span', { className: 'cm-choice' });
  if (choice?.hue !== undefined) {
    const dot = el('i');
    dot.style.background = choice.hue === null ? 'var(--area-none)' : `var(--area-${choice.hue})`;
    box.append(dot);
  }
  let end = 0;
  for (const [start, stop] of choice?.ranges ?? []) {
    box.append(option.label.slice(end, start), el('b', {}, option.label.slice(start, stop)));
    end = stop;
  }
  box.append(option.label.slice(end));
  return box;
}

/** Lists that open while writing: notes, headings, tags, days, and parts to insert. */
export const completing = (session: Session): Extension => [
  autocompletion({
    override: [(context) => complete(session, context)],
    icons: false,
    // The list opens together with the letter, so Enter never meets one that nobody has seen.
    activateOnTypingDelay: 0,
    interactionDelay: 0,
    maxRenderedOptions: 60,
    tooltipClass: () => 'cm-choices',
    addToOptions: [{ render: labelOf, position: 45 }],
  }),
  Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
];

