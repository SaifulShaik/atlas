import type { MarkdownConfig } from '@lezer/markdown';

/** The parts of [[Target#Heading|label]], with or without a leading "!". */
export const WIKI = /^(!?)\[\[([^[\]\n|#]*)(?:#([^[\]\n|]*))?(?:(\|)([^[\]\n]*))?\]\]/;
const TAG = /^#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/u;

/** No link or tag is longer than this. Keeps long lines quick. */
const REACH = 400;

const marked = { resolve: 'Marked', mark: 'MarkedMark' };

/** What Atlas and Obsidian add to Markdown. As part of the parser, none of it is found inside code. */
export const atlasSyntax: MarkdownConfig = {
  defineNodes: ['WikiLink', 'WikiEmbed', 'Tag', 'Marked', 'MarkedMark', 'Hidden'],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== 91 && next !== 33) return -1;
        const match = WIKI.exec(cx.slice(pos, Math.min(cx.end, pos + REACH)));
        if (!match) return -1;
        return cx.addElement(cx.elt(match[1] ? 'WikiEmbed' : 'WikiLink', pos, pos + match[0].length));
      },
    },
    {
      name: 'Tag',
      parse(cx, next, pos) {
        if (next !== 35 || (pos > cx.offset && !/[\s(,;]/.test(cx.slice(pos - 1, pos)))) return -1;
        const tag = TAG.exec(cx.slice(pos, Math.min(cx.end, pos + REACH)))?.[1]?.replace(/[/-]+$/, '');
        if (!tag || !/[^\d/]/.test(tag)) return -1;
        return cx.addElement(cx.elt('Tag', pos, pos + tag.length + 1));
      },
    },
    {
      name: 'Marked',
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
        const before = /\s|^$/.test(cx.slice(Math.max(cx.offset, pos - 1), pos));
        const after = /\s|^$/.test(cx.slice(pos + 2, Math.min(cx.end, pos + 3)));
        return cx.addDelimiter(marked, pos, pos + 2, !after, !before);
      },
      after: 'Emphasis',
    },
    {
      name: 'Hidden',
      parse(cx, next, pos) {
        if (next !== 37 || cx.char(pos + 1) !== 37) return -1;
        const end = cx.slice(pos + 2, cx.end).indexOf('%%');
        return end < 0 ? -1 : cx.addElement(cx.elt('Hidden', pos, pos + 4 + end));
      },
    },
  ],
};
