import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

/** Draws everything again, for changes outside the text: other notes, settings, a new day. */
export const refresh = StateEffect.define<null>();

const setFocus = StateEffect.define<boolean>();

/**
 * Whether Markdown marks show around the cursor. A note that was only opened stays clean:
 * marks appear once someone types, clicks or moves the cursor in it.
 */
const engaged = StateField.define<{ focused: boolean; acted: boolean }>({
  create: () => ({ focused: false, acted: false }),
  update(value, transaction) {
    const focus = transaction.effects.findLast((effect) => effect.is(setFocus));
    const acted = value.acted || transaction.isUserEvent('select') || transaction.isUserEvent('input') || transaction.isUserEvent('delete');
    const focused = focus ? (focus.value as boolean) : value.focused;
    return acted === value.acted && focused === value.focused ? value : { focused, acted };
  },
});

export const revealing = (state: EditorState): boolean => {
  const { focused, acted } = state.field(engaged);
  return focused && acted;
};

/** True when the cursor is in or right next to this part. Selecting a longer piece of text does not take its marks apart. */
export function touched(state: EditorState, from: number, to: number): boolean {
  return revealing(state) && state.selection.ranges.some((range) => (range.empty ? range.from >= from && range.from <= to : range.from >= from && range.to <= to));
}

/** Lights up a line for a moment, after a jump to it. */
export const flash = StateEffect.define<number>();
const flashed = Decoration.line({ class: 'cm-flash' });
const flashing = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(lines, transaction) {
    const at = transaction.effects.find((effect) => effect.is(flash));
    if (at) return Decoration.set([flashed.range(at.value as number)]);
    return transaction.docChanged || transaction.selection ? Decoration.none : lines;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const reveal: Extension = [engaged, flashing, EditorView.focusChangeEffect.of((_state, focusing) => setFocus.of(focusing))];
