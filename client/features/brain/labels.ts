import type { View } from './view.ts';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const HEIGHT = 20;
/** Space between a mark and its label. */
const AWAY = 9;
/** How long a label takes to appear or go. */
const FADE = 140;

export const overlaps = (a: Box, b: Box, margin = 0): boolean =>
  a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;

/** The boxes a label may use around a mark, best first: right, left, above, below. */
export function boxAt(side: number, x: number, y: number, width: number): Box {
  if (side === 0) return { x: x + AWAY, y: y - HEIGHT / 2, width, height: HEIGHT };
  if (side === 1) return { x: x - AWAY - width, y: y - HEIGHT / 2, width, height: HEIGHT };
  return { x: x - width / 2, y: side === 2 ? y - AWAY - HEIGHT : y + AWAY, width, height: HEIGHT };
}

interface Label {
  element: HTMLSpanElement;
  /** Which of the four boxes it uses. */
  side: number;
  strength: number;
  leaving: boolean;
  /** False once it started to leave. It cannot come back before it is gone. */
  settled: boolean;
}

export interface LabelSource {
  text: (note: number) => string;
  /** Position of a note, three numbers each. */
  at: Float32Array;
  chosen: number;
  /** Pixels of the canvas under a panel. */
  covered: { right: number; bottom: number };
  /** The brain stands still. Names then stand on whole pixels, because between two pixels letters look blurred. */
  resting?: boolean;
}

/** Names of notes, as HTML so they stay sharp. They never cover each other. */
export class Labels {
  private readonly layer: HTMLElement;
  private readonly style: CSSStyleDeclaration;
  private readonly ruler = document.createElement('canvas').getContext('2d');
  private readonly widths = new Map<string, number>();
  private readonly shown = new Map<number, Label>();
  private readonly spare: HTMLSpanElement[] = [];
  private readonly taken: Box[] = [];

  constructor(layer: HTMLElement) {
    this.layer = layer;
    this.style = getComputedStyle(layer);
    // Widths measured with the fallback font are wrong once the real one is there.
    void document.fonts?.ready.then(() => this.widths.clear());
  }

  private width(text: string): number {
    let width = this.widths.get(text);
    if (width === undefined) {
      if (this.ruler) this.ruler.font = `600 ${this.style.fontSize} ${this.style.fontFamily}`;
      width = Math.ceil(this.ruler?.measureText(text).width ?? text.length * 7) + 10;
      this.widths.set(text, width);
    }
    return width;
  }

  /**
   * Shows names for the first notes in `order` that have room, `most` at most. `passed` is the time since the last call.
   * Returns true while names still fade in or out, so another frame is needed.
   */
  place(view: View, order: readonly number[], most: number, { text, at, chosen, covered, resting }: LabelSource, passed: number): boolean {
    const { taken, shown } = this;
    const boxOf = (note: number, side: number): Box => {
      view.project(at[note * 3]!, at[note * 3 + 1]!, at[note * 3 + 2]!);
      return boxAt(side, view.at.x, view.at.y, this.width(text(note)));
    };
    taken.length = 0;
    // A name that fades out keeps its room until it is gone.
    for (const [note, label] of shown) if (label.leaving) taken.push(boxOf(note, label.side));
    for (const label of shown.values()) label.leaving = true;
    let count = 0;
    for (const note of order) {
      if (count >= most) break;
      const old = shown.get(note);
      if (old && !old.settled) continue;
      // A name that is there stays a little longer than a new one needs to come. That stops flicker.
      if (note !== chosen && view.clarity(at[note * 3]!, at[note * 3 + 1]!, at[note * 3 + 2]!) < (old ? 0.35 : 0.8)) continue;
      for (let i = 0; i < 4; i++) {
        const side = old ? (old.side + i) % 4 : i;
        const box = boxOf(note, side);
        if (box.x < 4 || box.y < 4 || box.x + box.width > view.width - covered.right - 4 || box.y + HEIGHT > view.height - covered.bottom - 4) continue;
        if (taken.some((other) => overlaps(box, other, old ? 1 : 8))) continue;
        taken.push(box);
        count++;
        const label = old ?? this.add(note, text(note));
        label.side = side;
        label.leaving = false;
        break;
      }
    }
    let fading = false;
    for (const [note, label] of shown) {
      const { element, leaving } = label;
      label.settled = !leaving;
      label.strength = Math.min(1, Math.max(0, label.strength + ((leaving ? -1 : 1) * passed) / FADE));
      if (leaving && !label.strength) {
        element.remove();
        this.spare.push(element);
        shown.delete(note);
        continue;
      }
      fading ||= leaving || label.strength < 1;
      const box = boxOf(note, label.side);
      const digits = resting ? 0 : 1;
      element.style.transform = `translate(${box.x.toFixed(digits)}px, ${box.y.toFixed(digits)}px)`;
      element.style.opacity = String(label.strength);
      element.toggleAttribute('data-chosen', note === chosen);
    }
    return fading;
  }

  private add(note: number, text: string): Label {
    const element = this.spare.pop() ?? document.createElement('span');
    element.textContent = text;
    this.layer.append(element);
    const label: Label = { element, side: 0, strength: 0, leaving: false, settled: true };
    this.shown.set(note, label);
    return label;
  }

  /** Forgets every name, because the notes changed. */
  clear(): void {
    this.shown.clear();
    this.layer.replaceChildren();
  }
}
