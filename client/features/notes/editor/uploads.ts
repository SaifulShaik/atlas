import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { isFileTarget } from '../../../../shared/links.ts';
import { basename, titleOf } from '../../../../shared/paths.ts';
import { api, messageOf } from '../../../lib/api.ts';
import { toast } from '../../../store/ui.ts';
import { el } from '../markdown.ts';
import type { Session } from '../session.ts';

class Waiting extends WidgetType {
  readonly id: number;
  readonly name: string;
  constructor(id: number, name: string) {
    super();
    this.id = id;
    this.name = name;
  }
  override eq(other: Waiting): boolean {
    return other.id === this.id;
  }
  override toDOM(): HTMLElement {
    return el('span', { className: 'cm-upload', role: 'status' }, `Adding ${this.name}`);
  }
}

const start = StateEffect.define<{ id: number; at: number; name: string }>({ map: (value, changes) => ({ ...value, at: changes.mapPos(value.at) }) });
const end = StateEffect.define<number>();

/** Where files that are on their way will go. The spots move along while people keep writing. */
const waiting = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(spots, transaction) {
    let next = spots.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(start)) next = next.update({ add: [Decoration.widget({ widget: new Waiting(effect.value.id, effect.value.name), side: 1 }).range(effect.value.at)] });
      if (effect.is(end)) next = next.update({ filter: (_from, _to, spot) => (spot.spec.widget as Waiting).id !== effect.value });
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

let count = 0;

/** Uploads one file and writes its embed where it was dropped, also when another note is on screen by then. */
async function add(session: Session, file: File, at: number): Promise<void> {
  const id = ++count;
  session.dispatch({ effects: start.of({ id, at, name: file.name }) });
  let insert = '';
  try {
    const { path } = await api.upload(file);
    const name = basename(path);
    // Other kinds of files cannot be shown inside a note, so they become a plain link.
    insert = isFileTarget(name) ? `${/\.(?:csv|xlsx?|docx?|pptx?|zip|txt|json|canvas)$/i.test(name) ? '' : '!'}[[${name}]]` : `[${name}](<${path}>)`;
  } catch (error) {
    toast(`"${file.name}" was not added. ${messageOf(error)}`, { kind: 'error' });
  }
  let spot = -1;
  session.state?.field(waiting).between(0, session.state.doc.length, (from, _to, value) => {
    if ((value.spec.widget as Waiting).id === id) spot = from;
  });
  // After Undo of the line it was in, the file is still in the files folder.
  if (spot < 0) return;
  const behind = session.state!.selection.main.head === spot;
  session.dispatch({
    changes: insert ? { from: spot, insert } : [],
    ...(behind && { selection: { anchor: spot + insert.length } }),
    effects: end.of(id),
    userEvent: 'input.drop',
  });
}

/** Several files go below each other, in the order they came. */
function addAll(session: Session, files: File[], at: number): void {
  const last = at + files.length - 1;
  session.dispatch({ changes: { from: at, insert: '\n'.repeat(files.length - 1) }, selection: { anchor: last } });
  files.forEach((file, i) => void add(session, file, at + i));
}

/** Pictures from the clipboard are all called "image.png". The name of the note says more. */
const named = (file: File, session: Session): File => (/^image\.\w+$/.test(file.name) ? new File([file], `${titleOf(session.path)}${file.name.slice(5)}`, { type: file.type }) : file);

export const uploads = (session: Session): Extension => [
  waiting,
  EditorView.domEventHandlers({
    paste(event, view) {
      const files = [...(event.clipboardData?.files ?? [])];
      // Text copied from an office program also brings a picture of itself.
      if (!files.length || event.clipboardData?.getData('text/plain')) return false;
      event.preventDefault();
      const { from, to } = view.state.selection.main;
      if (from !== to) view.dispatch({ changes: { from, to }, userEvent: 'delete' });
      addAll(session, files.map((file) => named(file, session)), from);
      return true;
    },
    drop(event, view) {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return false;
      event.preventDefault();
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      view.dispatch({ selection: { anchor: at }, userEvent: 'select' });
      view.focus();
      addAll(session, files, at);
      return true;
    },
  }),
];
