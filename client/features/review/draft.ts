import type { Learning, Run, RunStatus } from '../../../shared/types.ts';
import { titleOf } from '../../../shared/paths.ts';
import { plural } from '../../lib/words.ts';

export const isActive = ({ status }: Run): boolean => status === 'queued' || status === 'running';

/** The run that took the place of this one after "Ask for changes". */
export const newerVersion = (run: Run, runs: Run[]): Run | undefined =>
  runs.find((other) => other.revises === run.id && other.status !== 'failed' && other.status !== 'stopped');

export function statusText(run: Run, runs: Run[]): string {
  if (run.status === 'rejected' && newerVersion(run, runs)) return 'Replaced';
  const words: Record<RunStatus, string> = { queued: 'Next in line', running: 'Working', waiting: 'Waiting for you', approved: 'Saved', rejected: 'Discarded', failed: 'Did not work', stopped: 'Stopped' };
  return words[run.status];
}

/** How reading a source ended, in a few words. */
export function learnedText({ found, read, notes, problem }: Learning): string {
  if (notes.length) return plural(notes.length, 'summary', 'summaries');
  return problem || read ? 'Nothing to save' : found ? 'Nothing new' : 'No pages found';
}

/** What a run is called in the list: the note it is about, as soon as there is one. */
export const runTitle = (run: Run): string => run.draft?.title || (run.savedPath && titleOf(run.savedPath)) || run.skillName;

/** A price people can read. A very small one does not look like nothing. */
export function money(usd: number): string {
  if (usd <= 0) return '$0';
  return usd < 0.01 ? 'less than $0.01' : `$${usd.toFixed(2)}`;
}

export function duration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/**
 * Pictures from the web could tell a stranger that the draft was read, or carry words from other notes in their address.
 * In the preview they become links, whatever the settings say.
 */
export const withoutRemoteImages = (markdown: string): string =>
  markdown.replace(/!\[(?=[^\]]*\](?:\(\s*<?\s*(?:https?:)?\/\/|\[))/gi, '[').replace(/<(?=\/?(?:img|picture|source|video|audio|iframe|object|embed|svg|image)\b)/gi, '&lt;');

/** Web addresses in the draft that were not in the note before. Claude cannot open pages, so somebody has to check them. */
export function newAddresses(content: string, before: string | null): string[] {
  const find = (text: string): string[] => (text.match(/\bhttps?:\/\/[^\s<>"'`)\]]+/gi) ?? []).map((address) => address.replace(/[.,;:!?*_]+$/, ''));
  const known = new Set(find(before ?? ''));
  return [...new Set(find(content))].filter((address) => !known.has(address));
}
