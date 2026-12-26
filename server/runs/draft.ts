import { applyPatch, structuredPatch } from 'diff';
import type { Draft, NotePath } from '../../shared/types.ts';
import { freePath, safeTitle, titleOf } from '../../shared/paths.ts';
import { revOf } from '../vault.ts';
import type { Answer } from './stream.ts';

/** AI tools read files with these names as orders, in any folder. A draft must not become one. */
export const isReserved = (path: string): boolean => /^(?:claude|claude\.local|agents|gemini)$/i.test(titleOf(path));

export interface Base {
  path: NotePath;
  content: string;
  rev: string;
}

const HEAD = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
const MAX_SUMMARY = 1000;

/** Models like to put a whole answer into a code fence, or its title on top. */
function tidy(content: string, title: string): string {
  const text = content.replaceAll('\r\n', '\n').trim();
  const inner = /^(`{3,}|~{3,})(?:markdown|md)?[ \t]*\n([\s\S]*)\n\1$/.exec(text)?.[2] ?? text;
  const heading = /^#[ \t]+(.+)\n*/.exec(inner);
  return heading && safeTitle(heading[1]!).toLowerCase() === title.toLowerCase() ? inner.slice(heading[0].length) : inner;
}

export function newDraft(answer: Answer, folder: string, taken: (path: NotePath) => boolean): Draft {
  const wanted = safeTitle(answer.title, 'Draft');
  const title = isReserved(wanted) ? `${wanted} note` : wanted;
  const path = freePath(folder, title, taken);
  return { title: titleOf(path), summary: answer.summary.trim().slice(0, MAX_SUMMARY), content: `${tidy(answer.content, title)}\n`, path, before: null, baseRev: null };
}

export function editDraft(answer: Answer, note: Base): Draft {
  let content = tidy(answer.content, '');
  // Properties hold what other parts of the app rely on, so they do not get lost by accident.
  const head = HEAD.exec(note.content)?.[0].replaceAll('\r\n', '\n');
  if (head && !HEAD.test(content)) content = `${head.trimEnd()}\n${content}`;
  // The same line ends as before. Otherwise every line would count as changed.
  content += /\n*$/.exec(note.content.replaceAll('\r\n', '\n'))![0];
  if (/\r\n/.test(note.content)) content = content.replaceAll('\n', '\r\n');
  return { title: titleOf(note.path), summary: answer.summary.trim().slice(0, MAX_SUMMARY), content, path: note.path, before: note.content, baseRev: note.rev };
}

/**
 * The note changed after the draft was written. Moves the draft's changes onto the newer text.
 * When both changed the same lines, the draft stays as it is and only the comparison is new.
 */
export function rebase(draft: Draft, current: { content: string; rev: string }): { draft: Draft; fits: boolean } {
  const patch = structuredPatch('', '', draft.before ?? '', draft.content, undefined, undefined, { context: 1 });
  const merged = applyPatch(current.content, patch);
  return { draft: { ...draft, before: current.content, baseRev: current.rev, content: merged === false ? draft.content : merged }, fits: merged !== false };
}

/** The version an edit started from. Drafts that were saved without one get it from the text they hold. */
export const baseOf = (draft: Draft): string => draft.baseRev ?? revOf(draft.before ?? '');
