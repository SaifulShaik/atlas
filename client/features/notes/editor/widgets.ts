import { startCompletion } from '@codemirror/autocomplete';
import { EditorView, WidgetType } from '@codemirror/view';
import type { NotePath } from '../../../../shared/types.ts';
import { setTaskDone } from '../../../../shared/tasks.ts';
import { today } from '../../../lib/time.ts';
import { graphOf, useVault } from '../../../store/vault.ts';
import fields from '../../../ui/fields.module.css';
import { dateElement, el, renderMarkdown, showMissing } from '../markdown.ts';
import page from '../markdown.module.css';
import { changesBetween } from '../merge.ts';
import { readText } from '../texts.ts';

/** Ticks or unticks the task on a line. The cursor stays where it is. */
export function toggleTask(view: EditorView, position: number): boolean {
  const line = view.state.doc.lineAt(position);
  const box = /^[\s>]*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s/.exec(line.text);
  if (!box) return false;
  const done = box[1] === ' ';
  let next = setTaskDone(line.text, done, today());
  // Tasks inside quotes are not collected anywhere, so they only get their tick.
  if (next === line.text) next = line.text.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]');
  view.dispatch({
    changes: changesBetween(line.text, next).map(({ from, to, insert }) => ({ from: line.from + from, to: line.from + to, insert })),
    userEvent: 'input.task',
  });
  return true;
}

export class CheckboxWidget extends WidgetType {
  readonly done: boolean;
  readonly text: string;
  constructor(done: boolean, text: string) {
    super();
    this.done = done;
    this.text = text;
  }
  override eq(other: CheckboxWidget): boolean {
    return other.done === this.done && other.text === this.text;
  }
  override toDOM(view: EditorView): HTMLElement {
    const box = el('input', { type: 'checkbox', className: fields.check, checked: this.done, ariaLabel: this.text || 'Task', tabIndex: -1 });
    // The text keeps the cursor and the focus.
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('click', (event) => {
      event.preventDefault();
      toggleTask(view, view.posAtDOM(box));
    });
    return box;
  }
  override updateDOM(dom: HTMLElement): boolean {
    const box = dom as HTMLInputElement;
    box.checked = this.done;
    box.ariaLabel = this.text || 'Task';
    return true;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/** "due Friday" in place of due:2026-01-31. A click opens the days to choose from. */
export class DateWidget extends WidgetType {
  readonly kind: string;
  readonly day: string;
  readonly late: boolean;
  /** So that "today" turns into "1 day late" after midnight. */
  readonly now = today();
  constructor(kind: string, day: string, late: boolean) {
    super();
    this.kind = kind;
    this.day = day;
    this.late = late;
  }
  override eq(other: DateWidget): boolean {
    return other.kind === this.kind && other.day === this.day && other.late === this.late && other.now === this.now;
  }
  override toDOM(view: EditorView): HTMLElement {
    const element = dateElement(this.kind, this.day, this.late);
    element.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const start = view.posAtDOM(element) + this.kind.length + 1;
      view.dispatch({ selection: { anchor: start, head: start + this.day.length }, userEvent: 'select.pointer' });
      view.focus();
      if (this.kind === 'due') startCompletion(view);
    });
    return element;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

export class TextWidget extends WidgetType {
  readonly text: string;
  readonly className: string;
  constructor(text: string, className = '') {
    super();
    this.text = text;
    this.className = className;
  }
  override eq(other: TextWidget): boolean {
    return other.text === this.text && other.className === this.className;
  }
  override toDOM(): HTMLElement {
    return el('span', { className: this.className }, this.text);
  }
}

/** Pictures, sounds, films, tables and notes inside the note, drawn like on the finished page. */
export class PageWidget extends WidgetType {
  readonly source: string;
  readonly path: NotePath;
  readonly className: string;
  /** Other notes shown inside, by path and version. */
  readonly inside: string;
  constructor(source: string, path: NotePath, className: string, inside: NotePath[] = []) {
    super();
    this.source = source;
    this.path = path;
    this.className = className;
    const { notes, settings } = useVault.getState();
    this.inside = `${settings.remoteImages}|${inside.map((other) => `${other}@${notes.get(other)?.rev}`).join('|')}`;
  }
  override eq(other: PageWidget): boolean {
    return other.source === this.source && other.path === this.path && other.className === this.className && other.inside === this.inside;
  }
  override toDOM(view: EditorView): HTMLElement {
    const box = el('div', { className: `${page.page} ${this.className}` });
    const texts = new Map<NotePath, string>();
    const draw = (): void => {
      const { notes, settings } = useVault.getState();
      const missing = new Set<NotePath>();
      const textOf = (path: NotePath): string | null => {
        const text = texts.get(path);
        if (text === undefined) missing.add(path);
        return text ?? null;
      };
      box.replaceChildren(renderMarkdown(this.source, { path: this.path, notes, resolve: graphOf(notes).resolve, remoteImages: settings.remoteImages, textOf }));
      view.requestMeasure();
      for (const path of missing) {
        void readText(path).then((text) => {
          if (text === null || !box.isConnected) return;
          texts.set(path, text);
          draw();
        });
      }
    };
    draw();
    box.addEventListener('error', showMissing, true);
    for (const event of ['load', 'loadedmetadata', 'error']) box.addEventListener(event, () => view.requestMeasure(), true);
    return box;
  }
  override get estimatedHeight(): number {
    return this.className === 'cm-table' ? this.source.split('\n').length * 37 : -1;
  }
  override ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown' && event.type !== 'click' && event.type !== 'auxclick';
  }
}
