import type { NotePath } from '../../../shared/types.ts';
import { isFileTarget } from '../../../shared/links.ts';
import { go } from '../../app/router.ts';
import { openLink } from '../../store/actions.ts';
import { openNote } from '../../store/tabs.ts';
import { graphOf, useVault } from '../../store/vault.ts';
import { headingLine, vaultFile } from './markdown.ts';

/** Where a link leads, as data attributes. The editor and the finished page use the same ones. */
export function linkData(target: string, heading: string | null, from: NotePath): Record<string, string> {
  if (target && isFileTarget(target)) return { 'data-web': vaultFile(target, from) };
  const { notes } = useVault.getState();
  const path = target ? graphOf(notes).resolve(target, from) : from;
  if (!path) return { 'data-missing': target };
  const line = heading ? headingLine(notes.get(path), heading) : undefined;
  return { 'data-note': path, ...(line && { 'data-to': String(line) }) };
}

/** Opens what a link points at. Returns false when it is not one of ours, so the browser takes over. */
export function follow({ note, to, missing, tag, web }: DOMStringMap, from: NotePath | undefined, newTab: boolean): boolean {
  if (note) openNote(note, { newTab, line: to ? Number(to) : undefined });
  else if (missing !== undefined) openLink(missing, from, graphOf(useVault.getState().notes).resolve, newTab);
  else if (tag) go({ view: 'search', query: `#${tag}` });
  else if (web && /^(?:https?:|mailto:|tel:|\/)/i.test(web)) Object.assign(document.createElement('a'), { href: web, target: '_blank', rel: 'noopener noreferrer' }).click();
  else return false;
  return true;
}
