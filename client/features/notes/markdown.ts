import DOMPurify from 'dompurify';
import Parser, { type MarkdownIt } from 'markdown-it';
import type { NoteMeta, NotePath } from '../../../shared/types.ts';
import { fromDay, isDay } from '../../../shared/dates.ts';
import { isFileTarget, type Resolver } from '../../../shared/links.ts';
import { maskCode, splitFrontMatter } from '../../../shared/parse.ts';
import { dirname, titleOf } from '../../../shared/paths.ts';
import { toHref } from '../../app/router.ts';
import { fileUrl } from '../../lib/api.ts';
import { dueLabel, longDate, shortDate, today } from '../../lib/time.ts';
import fields from '../../ui/fields.module.css';
import { codeParts } from './code.ts';

export interface RenderContext {
  /** The file that holds the text. Links start from it, and its task boxes can be ticked. */
  path?: NotePath;
  notes: Map<NotePath, NoteMeta>;
  resolve: Resolver;
  /** Pictures from the web are only loaded when someone turned that on. */
  remoteImages: boolean;
  /** Text of another note, for ![[embeds]]. Null while it is not there yet. Left out inside an embed. */
  textOf?: (path: NotePath) => string | null;
}

type Finish = (element: HTMLElement) => void;

/**
 * Turns Markdown into a page. The source can come from anywhere, so it is treated as hostile:
 * everything goes through a short list of allowed tags first. What Atlas adds itself (links, task
 * boxes, pictures, callouts) is put in afterwards, through a mark the source cannot guess.
 */
export function renderMarkdown(source: string, context: RenderContext): DocumentFragment {
  const { body, lines } = splitFrontMatter(source);
  return renderBody(body, lines, context);
}

function renderBody(body: string, before: number, context: RenderContext): DocumentFragment {
  const nonce = crypto.randomUUID();
  const jobs: Finish[] = [];
  const mark = (job: Finish): string => `${nonce}:${jobs.push(job) - 1}`;
  const html = parser.render(body, { context, mark, before } satisfies Env);
  const page = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false }) ?? new DocumentFragment();
  for (const link of page.querySelectorAll('a')) finishLink(link, context);
  for (const image of page.querySelectorAll('img')) finishImage(image, context);
  for (const table of page.querySelectorAll('table')) table.replaceWith(el('div', { className: 'table', tabIndex: 0, role: 'region', ariaLabel: 'Table' }, table.cloneNode(true)));
  for (const element of page.querySelectorAll<HTMLElement>('[data-g]')) {
    const [key, index] = element.dataset.g!.split(':');
    element.removeAttribute('data-g');
    if (key === nonce) jobs[Number(index)]?.(element);
  }
  return page;
}

const ALLOWED_TAGS = (
  'a abbr b blockquote br caption cite code col colgroup dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q ' +
  's samp small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr'
).split(' ');
const ALLOWED_ATTR = 'align alt colspan data-g dir height href lang open reversed rowspan src start title width'.split(' ');
const ALLOWED_URI_REGEXP = /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

interface Env {
  context: RenderContext;
  mark: (job: Finish) => string;
  /** Lines of the file above the text. */
  before: number;
}

/** Creates an element with properties and children. Text never becomes HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const { data, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  if (data) Object.assign(element.dataset, data);
  element.append(...children);
  return element;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Points a link at a note, a heading in it, or a file in the vault. */
export function aimLink(link: HTMLAnchorElement, target: string, heading: string | null, { path, notes, resolve }: Pick<RenderContext, 'path' | 'notes' | 'resolve'>): void {
  if (target && isFileTarget(target)) {
    Object.assign(link, { href: vaultFile(target, path), target: '_blank', rel: 'noopener noreferrer', className: 'file' });
    return;
  }
  const found = target ? resolve(target, path) : (path ?? null);
  if (!found) {
    link.removeAttribute('href');
    Object.assign(link, { className: 'missing', tabIndex: 0, role: 'link', title: `There is no note called "${titleOf(target)}" yet` });
    link.dataset.missing = target;
    return;
  }
  const line = heading ? headingLine(notes.get(found), heading) : undefined;
  Object.assign(link, { href: toHref({ view: 'note', path: found, line }), className: 'note' });
  link.dataset.note = found;
  if (line) link.dataset.to = String(line);
}

/** The line of a heading. [[Note#Part#Detail]] means the last one. */
export function headingLine(note: NoteMeta | undefined, heading: string): number | undefined {
  const wanted = plainHeading(heading.split('#').at(-1)!);
  return note?.headings.find((one) => plainHeading(one.text) === wanted)?.line;
}

/** Headings are compared the way Obsidian does it: links leave out marks that would break them. */
const plainHeading = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Address of a file. The server looks for a bare name next to the note, in the files folder and then everywhere. */
export function vaultFile(target: string, from: NotePath | undefined): string {
  const parts = target.startsWith('.') && from ? dirname(from).split('/').filter(Boolean) : [];
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `${fileUrl(parts.join('/'))}${from ? `?from=${encodeURIComponent(from)}` : ''}`;
}

const isWeb = (address: string): boolean => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(address);

function finishLink(link: HTMLAnchorElement, context: RenderContext): void {
  const address = link.getAttribute('href');
  if (!address) return;
  if (isWeb(address)) {
    Object.assign(link, { target: '_blank', rel: 'noopener noreferrer', className: 'web' });
    return;
  }
  const [target = '', heading] = address.split('#').map(decode);
  aimLink(link, target.replace(/\.md$/i, ''), heading || null, context);
}

/** "logo.png|300" and "A chart|300x200" set the size of a picture. */
function sizeOf(label: string): { label: string; width?: number; height?: number } {
  const [, text = '', width, height] = /^(.*?)(?:^|\|)\s*(\d{1,4})(?:x(\d{1,4}))?\s*$/.exec(label) ?? [];
  return width ? { label: text, width: Number(width), height: height ? Number(height) : undefined } : { label };
}

function finishImage(image: HTMLImageElement, { path, remoteImages }: RenderContext): void {
  const address = image.getAttribute('src') ?? '';
  const { label, width, height } = sizeOf(image.alt);
  if (/^data:image\//i.test(address)) {
    image.alt = label;
  } else if (isWeb(address)) {
    if (!/^(?:https?:)?\/\//i.test(address)) {
      image.replaceWith(label);
      return;
    }
    if (!remoteImages) {
      image.replaceWith(remotePicture(address, label));
      return;
    }
    image.referrerPolicy = 'no-referrer';
  } else {
    image.src = vaultFile(decode(address), path);
  }
  Object.assign(image, { alt: label, loading: 'lazy', decoding: 'async' });
  if (width) image.width = width;
  if (height) image.height = height;
}

/** Shown instead of a picture from the web, because loading it tells its server who reads the note. */
export function remotePicture(address: string, label: string): HTMLElement {
  return el(
    'span',
    { className: 'remote' },
    el('span', {}, label ? `Picture from the web: ${label}` : 'Picture from the web'),
    el('a', { href: address, target: '_blank', rel: 'noopener noreferrer', className: 'web' }, address.replace(/^https?:\/\//i, '')),
    el('small', {}, 'Atlas does not load it, so nobody learns that you read this. You can allow this in the settings.'),
  );
}

const MEDIA = { audio: /\.(?:mp3|wav|m4a|ogg|flac)$/i, video: /\.(?:mp4|webm|mov)$/i, image: /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i };

/** A file inside the text: a picture, a sound, a film, or else a link to it. */
export function fileElement(target: string, alias: string | null, from: NotePath | undefined): HTMLElement {
  const address = vaultFile(target, from);
  const { label, width, height } = sizeOf(alias ?? '');
  const name = target.replace(/^.*\//, '');
  if (MEDIA.image.test(target)) return el('img', { src: address, alt: label || name, loading: 'lazy', decoding: 'async', ...(width && { width }), ...(height && { height }) });
  if (MEDIA.audio.test(target)) return el('audio', { src: address, controls: true, preload: 'metadata', ariaLabel: label || name });
  if (MEDIA.video.test(target)) return el('video', { src: address, controls: true, preload: 'metadata', ariaLabel: label || name, ...(width && { width }) });
  return el('a', { href: address, target: '_blank', rel: 'noopener noreferrer', className: 'file' }, label || name);
}

/** Says which file is missing instead of showing a broken picture. Listen for "error" on the page, in the capture phase. */
export function showMissing({ target }: Event): void {
  if (!(target instanceof HTMLImageElement || target instanceof HTMLMediaElement)) return;
  const name = decodeURIComponent(new URL(target.src, location.href).pathname.replace(/^.*\//, ''));
  target.replaceWith(el('span', { className: 'remote' }, el('span', {}, `"${name}" is not there`), el('small', {}, 'The file was moved, renamed or never added.')));
}

/** The part of a note below one heading, with the number of lines above it. */
export function sectionOf(source: string, heading: string | null, note: NoteMeta | undefined): { text: string; before: number } {
  const { body, lines } = splitFrontMatter(source);
  const start = heading ? headingLine(note, heading) : undefined;
  if (!start || !note) return { text: body, before: lines };
  const level = note.headings.find((one) => one.line === start)!.level;
  const end = note.headings.find((one) => one.line > start && one.level <= level)?.line;
  return { text: source.split('\n').slice(start - 1, end && end - 1).join('\n'), before: start - 1 };
}

function finishEmbed(element: HTMLElement, target: string, heading: string | null, alias: string | null, context: RenderContext): void {
  const path = target ? context.resolve(target, context.path) : (context.path ?? null);
  const link = el('a', {}, alias ?? (heading ? `${titleOf(target)}, ${heading}` : titleOf(target)));
  aimLink(link, target, heading, context);
  const text = path && context.textOf?.(path);
  if (!path || !context.textOf || path === context.path) {
    element.replaceWith(link);
    return;
  }
  element.className = 'embed';
  element.append(link);
  if (text == null) return;
  const section = sectionOf(text, heading, context.notes.get(path));
  element.append(el('div', {}, renderBody(section.text, section.before, { ...context, path, textOf: undefined })));
}

/** due:2026-01-31 in the words people use for it: "due Friday", "2 days late", "done 14 Jan". */
export function dateWords(kind: string, day: string): string {
  if (kind === 'done') return `done ${shortDate(fromDay(day).getTime())}`;
  const label = dueLabel(day);
  return /late$|^due/.test(label) ? label : `due ${label}`;
}

export const dateElement = (kind: string, day: string, late: boolean): HTMLElement =>
  el('time', { dateTime: day, title: `${kind} ${longDate(day)}`, className: late ? 'due late' : 'due' }, dateWords(kind, day));

/** Icons and colours exist for these; every other kind looks like a note. */
export const CALLOUTS: Record<string, string> = {
  note: 'note', info: 'note', todo: 'todo', abstract: 'summary', summary: 'summary', tldr: 'summary', tip: 'tip', hint: 'tip', important: 'tip',
  success: 'success', check: 'success', done: 'success', question: 'question', help: 'question', faq: 'question', warning: 'warning', caution: 'warning', attention: 'warning',
  failure: 'danger', fail: 'danger', missing: 'danger', danger: 'danger', error: 'danger', bug: 'danger', example: 'example', quote: 'quote', cite: 'quote',
};
export const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/;

export const calloutTitle = (kind: string, title: string): string => title || kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase().replaceAll('-', ' ');

const TASK_START = /^\[([ xX])\]\s+/;
const DATES = /(^|\s)(due|done):\s?(\d{4}-\d{2}-\d{2})(?=\s|$)|(^|\s)priority:high(?=\s|$)/g;
const TAG = /^#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/u;
const WIKI = /^(!?)\[\[([^[\]\n|#]*)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/;

/** What Atlas and Obsidian add to Markdown. */
function atlas(md: MarkdownIt): void {
  const envOf = (env: unknown): Env => env as Env;

  // [[Note]], [[Note#Heading|label]] and ![[picture.png]]
  md.inline.ruler.before('link', 'wiki', (state, silent) => {
    const char = state.src.charCodeAt(state.pos);
    if (char !== 0x5b && char !== 0x21) return false;
    const match = WIKI.exec(state.src.slice(state.pos, state.posMax));
    if (!match) return false;
    if (!silent) state.push('wiki', '', 0).meta = { embed: match[1] === '!', target: match[2]!.replace(/\\$/, '').trim(), heading: match[3]?.replace(/\\$/, '').trim() || null, alias: match[4]?.trim() || null };
    state.pos += match[0].length;
    return true;
  });
  md.renderer.rules.wiki = (tokens, index, _options, env) => {
    const { context, mark } = envOf(env);
    const { embed, target, heading, alias } = tokens[index]!.meta as { embed: boolean; target: string; heading: string | null; alias: string | null };
    if (embed && isFileTarget(target)) return `<span data-g="${mark((element) => element.replaceWith(fileElement(target, alias, context.path)))}"></span>`;
    if (embed) return `<div data-g="${mark((element) => finishEmbed(element, target, heading, alias, context))}"></div>`;
    const label = alias ?? (target ? (heading ? `${titleOf(target)}, ${heading}` : titleOf(target)) : (heading ?? ''));
    return `<a data-g="${mark((element) => aimLink(element as HTMLAnchorElement, target, heading, context))}">${md.utils.escapeHtml(label)}</a>`;
  };

  // #tags lead to the search.
  md.inline.ruler.push('tag', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x23 || (state.pos > 0 && !/[\s(,;]/.test(state.src[state.pos - 1]!))) return false;
    const tag = TAG.exec(state.src.slice(state.pos, state.posMax))?.[1]?.replace(/[/-]+$/, '');
    if (!tag || !/[^\d/]/.test(tag)) return false;
    if (!silent) state.push('tag', '', 0).content = tag;
    state.pos += tag.length + 1;
    return true;
  });
  md.renderer.rules.tag = (tokens, index, _options, env) => {
    const tag = tokens[index]!.content;
    const finish: Finish = (element) => Object.assign(element, { className: 'tag', href: toHref({ view: 'search', query: `#${tag}` }) }).setAttribute('data-tag', tag);
    return `<a data-g="${envOf(env).mark(finish)}">#${md.utils.escapeHtml(tag)}</a>`;
  };

  // ==marked words== and %%comments%%, which only show while editing.
  md.inline.ruler.before('emphasis', 'marked', (state, silent) => {
    const { src, pos, posMax } = state;
    if (!src.startsWith('==', pos) || /\s/.test(src[pos + 2] ?? ' ')) return false;
    const end = src.indexOf('==', pos + 3);
    if (end < 0 || end >= posMax || /\s/.test(src[end - 1]!)) return false;
    if (!silent) {
      state.push('mark_open', 'mark', 1);
      state.pos = pos + 2;
      state.posMax = end;
      md.inline.tokenize(state);
      state.push('mark_close', 'mark', -1);
    }
    state.pos = end + 2;
    state.posMax = posMax;
    return true;
  });
  md.inline.ruler.before('emphasis', 'comment', (state) => {
    if (!state.src.startsWith('%%', state.pos)) return false;
    const end = state.src.indexOf('%%', state.pos + 2);
    if (end < 0) return false;
    state.pos = end + 2;
    return true;
  });
  md.block.ruler.before('fence', 'comment', (state, start, end, silent) => {
    const text = (line: number): string => state.src.slice(state.bMarks[line]! + state.tShift[line]!, state.eMarks[line]);
    if (!/^%%(?!.*%%.*\S)/.test(text(start))) return false;
    let last = start;
    if (!/%%.*%%/.test(text(start))) for (last++; last < end && !text(last).includes('%%'); last++);
    if (last >= end) return false;
    if (!silent) state.line = last + 1;
    return true;
  }, { alt: ['paragraph', 'blockquote', 'list'] });

  // Task boxes and callouts are ordinary list items and quotes until here.
  md.core.ruler.after('block', 'atlas', (state) => {
    const { tokens } = state;
    const { mark, before, context } = envOf(state.env);
    tokens.forEach((token, i) => {
      const { map } = token;
      const line = map ? map[0] + before + 1 : 0;
      const inline = tokens[i + 2];
      let finish: Finish = () => {};
      if (token.type === 'list_item_open' && inline?.type === 'inline' && TASK_START.test(inline.content)) {
        const done = !inline.content.startsWith('[ ]');
        inline.content = inline.content.replace(TASK_START, '');
        inline.meta = { task: true, done };
        finish = (item) => {
          item.classList.add('task');
          if (done) item.classList.add('done');
          const text = item.querySelector('p')?.textContent ?? item.firstChild?.textContent ?? 'Task';
          item.prepend(el('input', { type: 'checkbox', className: fields.check, checked: done, disabled: !context.path, ariaLabel: text.trim(), data: { task: String(line), path: context.path ?? '' } }));
        };
      } else if (token.type === 'th_open' || token.type === 'td_open') {
        // Styles are not allowed on the page, so columns are aligned the old way.
        const side = /text-align:(\w+)/.exec(String(token.attrGet('style')))?.[1];
        token.attrs = side ? [['align', side]] : null;
      } else if (token.type === 'blockquote_open' && inline?.type === 'inline') {
        const [first = '', ...rest] = inline.content.split('\n');
        const match = CALLOUT.exec(first);
        if (match) {
          const [, kind = 'note', folded, title = ''] = match;
          inline.content = rest.join('\n');
          finish = (quote) => finishCallout(quote, kind, title, folded, context);
        }
      }
      if (map && token.nesting >= 0 && token.type !== 'inline') {
        const job = finish;
        token.attrSet(
          'data-g',
          mark((element) => {
            element.dataset.line = String(line);
            job(element);
          }),
        );
      }
    });
  });

  const fence = (code: string, language: string, attributes: string, env: Env): string => {
    const finish: Finish = (block) => {
      if (language) block.dataset.language = language;
      block.replaceChildren(el('code', {}, ...colouredCode(code, language)));
    };
    // The block already carries a mark for its line; the code gets one of its own.
    return `<pre${attributes}><code data-g="${env.mark((element) => finish(element.parentElement!))}"></code></pre>`;
  };
  md.renderer.rules.fence = (tokens, index, _options, env, renderer) => fence(tokens[index]!.content.replace(/\n$/, ''), tokens[index]!.info.trim().split(/\s+/)[0] ?? '', renderer.renderAttrs(tokens[index]!), envOf(env));
  md.renderer.rules.code_block = (tokens, index, _options, env, renderer) => fence(tokens[index]!.content.replace(/\n$/, ''), '', renderer.renderAttrs(tokens[index]!), envOf(env));

  // The dates of a task, in words.
  md.core.ruler.push('dates', (state) => {
    const { mark } = envOf(state.env);
    for (const token of state.tokens) {
      if (!(token.meta as { task?: boolean } | null)?.task) continue;
      const { done } = token.meta as { done: boolean };
      token.children = token.children!.flatMap((child) => {
        if (child.type !== 'text' || !child.content.match(DATES)) return [child];
        const parts = [];
        let last = 0;
        const text = (content: string): void => {
          const part = new state.Token('text', '', 0);
          part.content = content;
          if (content) parts.push(part);
        };
        for (const match of child.content.matchAll(DATES)) {
          const [all, , kind, day] = match;
          if (kind && !isDay(day!)) continue;
          text(`${child.content.slice(last, match.index)} `);
          const part = new state.Token('html_inline', '', 0);
          const job: Finish = (element) => element.replaceWith(kind ? dateElement(kind, day!, kind === 'due' && !done && day! < today()) : el('span', { className: 'due' }, 'high priority'));
          part.content = `<span data-g="${mark(job)}"></span>`;
          parts.push(part);
          last = match.index + all.length;
        }
        text(child.content.slice(last));
        return parts;
      });
    }
  });
}

function finishCallout(quote: HTMLElement, kind: string, title: string, folded: string | undefined, context: RenderContext): void {
  const head = renderBody(calloutTitle(kind, title), 0, { ...context, textOf: undefined }).firstElementChild!;
  const callout = el(folded ? 'details' : 'div', { className: 'callout', data: { kind: CALLOUTS[kind.toLowerCase()] ?? 'note', line: quote.dataset.line! } }, el(folded ? 'summary' : 'p', { className: 'calloutTitle' }, ...head.childNodes));
  if (folded === '+') callout.setAttribute('open', '');
  const first = quote.querySelector(':scope > p');
  if (first && !first.childNodes.length) first.remove();
  callout.append(...quote.childNodes);
  quote.replaceWith(callout);
}

/** Pieces of code with a class for each kind of word. */
export function colouredCode(code: string, language: string): (Node | string)[] {
  const pieces: (Node | string)[] = [];
  let last = 0;
  for (const { from, to, kind } of codeParts(code, language)) {
    pieces.push(code.slice(last, from), el('span', { className: `code-${kind}` }, code.slice(from, to)));
    last = to;
  }
  return [...pieces, code.slice(last)];
}

const parser = new Parser({ html: true, linkify: true, breaks: true }).use(atlas);
parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

/** Notes that this text shows inside itself. */
export function embeddedNotes(source: string, from: NotePath | undefined, resolve: Resolver): NotePath[] {
  const found = new Set<NotePath>();
  for (const [, target = ''] of maskCode(source).matchAll(/!\[\[([^[\]\n|#]+)/g)) {
    const path = isFileTarget(target.trim()) ? null : resolve(target, from);
    if (path && path !== from) found.add(path);
  }
  return [...found];
}
