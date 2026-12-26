import type { NoteMeta, NotePath } from '../types.ts';
import { followMoves, relativePath, rewriteLinks, type Resolver } from '../links.ts';
import { splitFrontMatter } from '../parse.ts';
import { dirname, stripMd, titleOf } from '../paths.ts';
import { appendBlock, taskLine, type NewTask } from './thoughts.ts';

/** The shortest name that leads to a note from there. */
export const linkName = (to: NotePath, from: NotePath, resolve: Resolver): string => (resolve(titleOf(to), from) === to ? titleOf(to) : stripMd(to));

const encode = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

/** Points every link with this target at a note. `part` leads to a heading in it. */
export function retarget(source: string, from: NotePath, isOld: (target: string) => boolean, to: NotePath, resolve: Resolver): string {
  return rewriteLinks(source, (link) => (!isOld(link.target) ? null : link.kind === 'md' ? encode(relativePath(dirname(from), to)) : linkName(to, from, resolve)));
}

/** What the front matter says, as lines people can read. Tags stay tags. */
function propertyLines(props: Record<string, unknown>, tags: string[], text: string): string[] {
  const missing = tags.filter((tag) => !text.toLowerCase().includes(`#${tag.toLowerCase()}`)).map((tag) => `#${tag}`);
  const others = Object.entries(props)
    .filter(([name, value]) => !/^(?:tags?|alias(?:es)?|created)$/.test(name) && value !== null && value !== '')
    .map(([name, value]) => `- ${name}: ${typeof value === 'string' || typeof value === 'number' ? value : JSON.stringify(value)}`);
  return [...others, ...(missing.length ? [`${others.length ? '\n' : ''}${missing.join(' ')}`] : [])];
}

/** The text of a note without its front matter and without a first line that only repeats the name. */
export function ownText(title: string, content: string): string {
  const text = splitFrontMatter(content).body.trim();
  const [first = '', ...rest] = text.split('\n');
  return first.replace(/^#{1,6}\s+/, '').trim().toLowerCase() === title.toLowerCase() ? rest.join('\n').trim() : text;
}

type Source = { meta: Pick<NoteMeta, 'path' | 'title' | 'tags' | 'props'>; content: string };

/**
 * Adds a whole note to the end of another one, under its own name. `written` says when it was written:
 * a day such as "3 Mar 2026", or a link to that day's note.
 */
export function mergeInto(target: string, into: NotePath, { meta, content }: Source, written: string, resolve: Resolver): string {
  // Links with a path start from another folder now.
  const text = ownText(meta.title, followMoves(content, { before: meta.path, after: into }, new Map(), resolve, resolve));
  return appendBlock(target, [`## ${meta.title}`, `Written on ${written}.`, propertyLines(meta.props, meta.tags, text).join('\n'), text].filter(Boolean).join('\n\n'));
}

/** A task with everything the note said, indented below it so it stays together. */
export function taskFromNote(task: NewTask, into: NotePath, { meta, content }: Source, resolve: Resolver): string {
  const text = ownText(meta.title, followMoves(content, { before: meta.path, after: into }, new Map(), resolve, resolve));
  const more = [text === task.text ? '' : text, propertyLines(meta.props, meta.tags, text).join('\n')].filter(Boolean).join('\n\n');
  return [taskLine(task), ...(more ? more.split('\n').map((line) => (line ? `  ${line}` : '')) : [])].join('\n');
}

/** Adds a link at the end of a note, next to links that were added the same way. */
export function addRelated(source: string, name: string): string {
  const lines = source.trimEnd().split('\n');
  const last = lines.at(-1)!;
  if (/^Related: .*\]\]$/.test(last)) return `${[...lines.slice(0, -1), `${last}, [[${name}]]`].join('\n')}\n`;
  return appendBlock(source, `Related: [[${name}]]`);
}
