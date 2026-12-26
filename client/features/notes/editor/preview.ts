import { syntaxTree } from '@codemirror/language';
import { RangeSet, RangeValue, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { isDay } from '../../../../shared/dates.ts';
import { isFileTarget } from '../../../../shared/links.ts';
import { dirname } from '../../../../shared/paths.ts';
import { today } from '../../../lib/time.ts';
import { graphOf, useVault } from '../../../store/vault.ts';
import { codeParts } from '../code.ts';
import { linkData } from '../links.ts';
import { CALLOUT, CALLOUTS, calloutTitle } from '../markdown.ts';
import type { Session } from '../session.ts';
import { refresh, revealing, touched } from './reveal.ts';
import { WIKI } from './syntax.ts';
import { showsTable } from './tables.ts';
import { CheckboxWidget, DateWidget, PageWidget, TextWidget } from './widgets.ts';

const hide = Decoration.replace({});
const quiet = Decoration.mark({ class: 'cm-quiet' });
const prefix = Decoration.mark({ class: 'cm-prefix' });
const bullet = Decoration.mark({ class: 'cm-bullet' });
const number = Decoration.mark({ class: 'cm-number' });
const styles: Record<string, Decoration> = {
  Emphasis: Decoration.mark({ class: 'cm-em' }),
  StrongEmphasis: Decoration.mark({ class: 'cm-strong' }),
  Strikethrough: Decoration.mark({ class: 'cm-strike' }),
  Marked: Decoration.mark({ class: 'cm-marked' }),
  InlineCode: Decoration.mark({ class: 'cm-code' }),
  Hidden: quiet,
  LinkReference: quiet,
  HTMLTag: Decoration.mark({ class: 'cm-html' }),
  HTMLBlock: Decoration.mark({ class: 'cm-html' }),
  Comment: Decoration.mark({ class: 'cm-html' }),
  CommentBlock: Decoration.mark({ class: 'cm-html' }),
};
const headMark = Decoration.mark({ class: 'cm-headMark' });
const quoteMark = Decoration.mark({ class: 'cm-quoteMark' });
const codeWords = { comment: Decoration.mark({ class: 'code-comment' }), string: Decoration.mark({ class: 'code-string' }), word: Decoration.mark({ class: 'code-word' }) };

class Rule extends WidgetType {
  override eq(): boolean {
    return true;
  }
  override toDOM(): HTMLElement {
    const rule = document.createElement('span');
    rule.className = 'cm-rule';
    return rule;
  }
}
const rule = Decoration.replace({ widget: new Rule() });

class Solid extends RangeValue {}
const solid = new Solid();

/** How one line is drawn. Deeper parts of the text add to it or overrule it. */
interface Look {
  classes: Set<string>;
  /** Depth of lists and quotes, which sets the space on the left. */
  list: number;
  quotes: number;
  data?: Record<string, string>;
  /** Spaces, bullet and box in front of the text of a list item. */
  prefix?: { from: number; to: number; first: boolean };
}

const DATES = /(?<=^|\s)(?:(due|done):\s?(\d{4}-\d{2}-\d{2})|(priority:high))(?=\s|$)/g;

function draw(view: EditorView, path: string): { decorations: DecorationSet; atoms: RangeSet<Solid> } {
  const { state } = view;
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  const atoms: Range<Solid>[] = [];
  const looks = new Map<number, Look>();
  const { resolve } = graphOf(useVault.getState().notes);
  const near = (from: number, to: number): boolean => touched(state, from, to);
  const add = (from: number, to: number, decoration: Decoration): void => {
    if (from < to) ranges.push(decoration.range(from, to));
  };
  const lookAt = (line: number): Look => {
    let look = looks.get(line);
    if (!look) looks.set(line, (look = { classes: new Set(), list: 0, quotes: 0 }));
    return look;
  };

  for (const { from: start, to: end } of view.visibleRanges) {
    /** Calls back for every visible line of a block. */
    const eachLine = (from: number, to: number, look: (look: Look, line: { from: number; to: number; text: string }) => void): void => {
      for (let at = Math.max(from, start); at <= Math.min(to, end); ) {
        const line = doc.lineAt(at);
        look(lookAt(line.from), line);
        at = line.to + 1;
      }
    };
    let quotes = 0;
    let lists = 0;
    /** Whether the marks of the formatting around this spot are showing. */
    const open: boolean[] = [];

    syntaxTree(state).iterate({
      from: start,
      to: end,
      enter(ref) {
        const { name, from, to } = ref;
        const heading = /^(?:ATX|(Setext))Heading(\d)$/.exec(name);
        if (heading) {
          eachLine(from, to, (look) => look.classes.add(`cm-h${heading[2]}`));
          if (heading[1]) return;
          const text = doc.sliceString(from, to);
          const [marks] = /^#+[ \t]*/.exec(text)!;
          const closing = /[ \t]+#+[ \t]*$/.exec(text.slice(marks.length))?.[0].length ?? 0;
          const shown = near(doc.lineAt(from).from, doc.lineAt(to).to);
          add(from, from + marks.length, shown ? headMark : hide);
          add(to - closing, to, shown ? quiet : hide);
          return;
        }
        switch (name) {
          case 'HeaderMark':
            if (/^[=-]/.test(doc.sliceString(from, from + 1))) add(from, to, quiet);
            return;
          case 'Emphasis':
          case 'StrongEmphasis':
          case 'Strikethrough':
          case 'Marked':
          case 'InlineCode':
            add(from, to, styles[name]!);
            open.push(near(from, to));
            return;
          case 'EmphasisMark':
          case 'StrikethroughMark':
          case 'MarkedMark':
            add(from, to, open.at(-1) ? quiet : hide);
            return;
          case 'CodeMark':
            if (ref.node.parent?.name === 'InlineCode') add(from, to, open.at(-1) ? quiet : hide);
            return;
          case 'Escape':
            if (!near(from, to)) add(from, from + 1, hide);
            return;
          case 'Tag':
            add(from, to, Decoration.mark({ class: 'cm-tag', attributes: { 'data-tag': doc.sliceString(from + 1, to) } }));
            return;
          case 'WikiLink':
            wikiLink(from, to);
            return;
          case 'WikiEmbed':
          case 'Image':
            embed(from, to);
            return false;
          case 'Link':
            return link(ref.node) ? undefined : false;
          case 'Autolink': {
            const shown = near(from, to);
            add(from, from + 1, shown ? quiet : hide);
            add(to - 1, to, shown ? quiet : hide);
            return;
          }
          case 'URL':
            if (/^(?:Link|Image|LinkReference)$/.test(ref.node.parent?.name ?? '')) return;
            add(from, to, webLink(doc.sliceString(from, to)));
            return;
          case 'HorizontalRule':
            if (near(from, to)) add(from, to, quiet);
            else add(from, to, rule);
            return;
          case 'Blockquote':
            quotes++;
            quote(ref.node, eachLine);
            return;
          case 'QuoteMark': {
            const after = doc.sliceString(to, to + 1) === ' ' ? 1 : 0;
            add(from, to + after, near(from, to + after) ? quoteMark : hide);
            return;
          }
          case 'BulletList':
          case 'OrderedList':
            lists++;
            return;
          case 'ListItem':
            listItem(ref.node, eachLine);
            return;
          case 'FencedCode':
          case 'CodeBlock':
            code(ref.node, eachLine);
            return false;
          case 'Table':
            if (showsTable(state, from, to, ref.node.parent)) return false;
            eachLine(from, to, (look) => look.classes.add('cm-tableRow'));
            return;
          case 'TableDelimiter':
            add(from, to, quiet);
            return;
          default:
            if (styles[name]) add(from, to, styles[name]);
        }
        return;
      },
      leave({ name }) {
        if (/^(?:Emphasis|StrongEmphasis|Strikethrough|Marked|InlineCode)$/.test(name)) open.pop();
        else if (name === 'Blockquote') quotes--;
        else if (name === 'BulletList' || name === 'OrderedList') lists--;
      },
    });

    function quote(node: SyntaxNode, lines: typeof eachLine): void {
      const first = doc.lineAt(node.from);
      const callout = quotes === 1 ? CALLOUT.exec(first.text.slice(node.from - first.from).replace(/^>\s?/, '')) : null;
      const last = doc.lineAt(node.to).from;
      lines(node.from, node.to, (look, line) => {
        look.quotes = quotes;
        look.classes.add(callout ? 'cm-callout' : 'cm-quote');
        if (!callout) return;
        if (line.from === last) look.classes.add('cm-callout-end');
        if (line.from !== first.from) return;
        look.classes.add('cm-callout-top').add('callout');
        look.data = { 'data-kind': CALLOUTS[callout[1]!.toLowerCase()] ?? 'note' };
        const [, kind = '', , title = ''] = callout;
        const mark = first.text.indexOf('[!');
        const at = first.from + mark;
        if (near(first.from, first.to)) add(at, first.to - title.length, quiet);
        else ranges.push(Decoration.replace({ widget: title ? undefined : new TextWidget(calloutTitle(kind, '')) }).range(at, first.to - title.length));
      });
    }

    function listItem(node: SyntaxNode, lines: typeof eachLine): void {
      const mark = node.getChild('ListMark');
      if (!mark) return;
      const first = doc.lineAt(node.from);
      const box = node.getChild('Task')?.getChild('TaskMarker');
      const after = /^[ \t]*/.exec(doc.sliceString((box ?? mark).to, first.to))![0].length;
      const content = (box ?? mark).to + (box ? Math.min(after, 1) : after);
      /** Column where the text of the item starts, in the file. */
      const column = content - (box ? 4 : 0) - first.from;
      lines(node.from, node.to, (look, line) => {
        const inQuote = /^(?:[ \t]*>[ \t]?)*/.exec(line.text)![0].length * Number(quotes > 0);
        look.list = lists;
        if (line.from === first.from) {
          look.prefix = { from: line.from + inQuote, to: content, first: true };
          return;
        }
        look.classes.delete('cm-done');
        const space = /^[ \t]*/.exec(line.text.slice(inQuote))![0].length;
        look.prefix = { from: line.from + inQuote, to: line.from + inQuote + Math.min(space, Math.max(0, column - inQuote)), first: false };
      });
      if (first.from < start || first.from > end) return;
      if (!box) {
        add(mark.from, mark.to, /\d/.test(doc.sliceString(mark.from, mark.to)) ? number : bullet);
        return;
      }
      const done = doc.sliceString(box.from + 1, box.from + 2) !== ' ';
      const text = first.text.slice(content - first.from);
      add(mark.from, box.from, hide);
      ranges.push(Decoration.replace({ widget: new CheckboxWidget(done, text) }).range(box.from, box.to));
      atoms.push(solid.range(mark.from, content));
      if (done) lookAt(first.from).classes.add('cm-done');
      for (const match of text.matchAll(DATES)) {
        const [all, kind, day, high] = match;
        if (day && !isDay(day)) continue;
        const from = content + match.index;
        if (near(from, from + all.length)) continue;
        const widget = high ? new TextWidget('high priority', 'due') : new DateWidget(kind!, day!, kind === 'due' && !done && day! < today());
        ranges.push(Decoration.replace({ widget }).range(from, from + all.length));
      }
    }

    function code(node: SyntaxNode, lines: typeof eachLine): void {
      const first = doc.lineAt(node.from).from;
      const last = doc.lineAt(node.to);
      const fenced = node.name === 'FencedCode';
      const marks = node.getChildren('CodeMark');
      const closed = marks.length > 1;
      lines(node.from, node.to, (look, line) => {
        look.classes.add('cm-codeLine');
        if (line.from === first) look.classes.add(fenced ? 'cm-fence' : '').add('cm-codeTop');
        if (line.from === last.from) look.classes.add(fenced && closed ? 'cm-fence' : '').add('cm-codeEnd');
      });
      for (const mark of marks) if (!near(node.from, node.to)) add(mark.from, mark.to, hide);
      const texts = node.getChildren('CodeText');
      const info = node.getChild('CodeInfo');
      // Inside lists and quotes the code comes in pieces, with marks in between.
      if (!info || texts.length !== 1) return;
      const { from, to } = texts[0]!;
      for (const part of codeParts(doc.sliceString(from, to), doc.sliceString(info.from, info.to).split(/\s/)[0]!)) {
        if (from + part.to >= start && from + part.from <= end) add(from + part.from, from + part.to, codeWords[part.kind]);
      }
    }

    function wikiLink(from: number, to: number): void {
      const [, , target = '', heading, pipe, label] = WIKI.exec(doc.sliceString(from, to))!;
      const wanted = target.replace(/\\$/, '').trim();
      const attributes = linkData(wanted, heading?.trim() || null, path);
      const text = Decoration.mark({ class: attributes['data-missing'] === undefined ? 'cm-link' : 'cm-link cm-missing', attributes });
      add(from, to, text);
      if (near(from, to)) {
        add(from, from + 2, quiet);
        add(to - 2, to, quiet);
        return;
      }
      if (pipe && label) add(from, to - 2 - label.length, hide);
      else {
        const folder = dirname(wanted);
        const name = from + 2 + (folder ? target.indexOf(folder) + folder.length + 1 : 0);
        add(from, target ? name : name + 1, hide);
        const hash = from + 2 + target.length;
        if (target && heading !== undefined) ranges.push(Decoration.replace({ widget: new TextWidget(', ') }).range(hash, hash + 1));
      }
      add(to - 2, to, hide);
    }

    function link(node: SyntaxNode): boolean {
      const url = node.getChild('URL');
      const [before, after] = node.getChildren('LinkMark');
      // Plain [words in brackets] are not a link.
      if (!url || !before || !after) return false;
      const shown = near(node.from, node.to);
      const address = doc.sliceString(url.from, url.to).replace(/^<|>$/g, '');
      add(before.to, after.from, webLink(address));
      if (before.to === after.from && !shown) {
        add(before.from, url.from, hide);
        add(url.from, url.to, webLink(address));
        add(url.to, node.to, hide);
        return true;
      }
      add(before.from, before.to, shown ? quiet : hide);
      add(after.from, node.to, shown ? quiet : hide);
      return true;
    }

    function webLink(address: string): Decoration {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|www\.)/i.test(address)) return Decoration.mark({ class: 'cm-link cm-web', attributes: { 'data-web': address.replace(/^www\./i, 'https://www.') } });
      let target = address;
      try {
        target = decodeURIComponent(address);
      } catch {
        // Not encoded after all.
      }
      const [file = '', heading] = target.split('#');
      const attributes = linkData(file.replace(/\.md$/i, ''), heading || null, path);
      return Decoration.mark({ class: attributes['data-missing'] === undefined ? 'cm-link' : 'cm-link cm-missing', attributes });
    }

    function embed(from: number, to: number): void {
      const source = doc.sliceString(from, to);
      const target = WIKI.exec(source)?.[2]?.trim();
      const other = target && !isFileTarget(target) ? resolve(target, path) : null;
      const line = doc.lineAt(from);
      const alone = line.text.trim() === source || line.text.replace(/^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?/, '') === source;
      const widget = new PageWidget(source, path, alone ? 'cm-embed' : 'cm-embed cm-inline', other ? [other] : []);
      if (near(from, to)) {
        add(from, to, quiet);
        ranges.push(Decoration.widget({ widget, side: 1 }).range(to));
      } else ranges.push(Decoration.replace({ widget }).range(from, to));
    }
  }

  for (const [from, { classes, list, quotes, data, prefix: lead }] of looks) {
    if (list) {
      classes.add(lead?.first ? 'cm-item' : 'cm-more');
      if (lead && lead.from < lead.to) {
        if (lead.first) add(lead.from, lead.to, prefix);
        else add(lead.from, lead.to, hide);
      }
    }
    const style = `${list ? `--list:${list};` : ''}${quotes ? `--quotes:${quotes};` : ''}`;
    ranges.push(Decoration.line({ class: [...classes].filter(Boolean).join(' '), attributes: { ...data, ...(style && { style }) } }).range(from));
  }
  return { decorations: Decoration.set(ranges, true), atoms: RangeSet.of(atoms, true) };
}

/** Shows Markdown the way it will look, and the marks only around the cursor. */
export const preview = (session: Session) => {
  const plugin = ViewPlugin.fromClass(
    class {
      drawn: ReturnType<typeof draw>;
      /** While the mouse button is down nothing changes shape, so the text does not move away under the pointer. */
      held = false;
      readonly release: () => void;

      constructor(view: EditorView) {
        this.drawn = draw(view, session.path);
        this.release = () => {
          if (!this.held) return;
          this.held = false;
          view.dispatch({ effects: refresh.of(null) });
        };
        addEventListener('pointerup', this.release);
        addEventListener('pointercancel', this.release);
      }

      update({ docChanged, viewportChanged, selectionSet, startState, state, transactions, view }: ViewUpdate): void {
        const redraw = docChanged || viewportChanged || syntaxTree(startState) !== syntaxTree(state) || transactions.some((one) => one.effects.some((effect) => effect.is(refresh)));
        if (redraw || (!this.held && (selectionSet || revealing(startState) !== revealing(state)))) this.drawn = draw(view, session.path);
      }

      destroy(): void {
        removeEventListener('pointerup', this.release);
        removeEventListener('pointercancel', this.release);
      }
    },
    {
      decorations: ({ drawn }) => drawn.decorations,
      eventHandlers: {
        pointerdown(event) {
          if (event.button === 0) this.held = true;
        },
      },
      provide: (self) => EditorView.atomicRanges.of((view) => view.plugin(self)?.drawn.atoms ?? RangeSet.empty),
    },
  );
  return plugin;
};
