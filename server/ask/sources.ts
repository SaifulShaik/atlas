import type { NoteMeta, NotePath } from '../../shared/types.ts';
import { makeResolver } from '../../shared/links.ts';
import { findLinks, maskCode } from '../../shared/parse.ts';
import { linkName } from '../../shared/tidy.ts';

/** Knows which notes an answer may name, and how to link to them from a place. */
export interface Sources {
  /** The note behind a path or a name, if it was given to Claude. */
  find: (written: unknown) => NotePath | null;
  /** "[[Pricing]], [[Goals]]" for the ones that exist, at most four. */
  links: (written: unknown) => string;
  /** Turns links to notes that do not exist into plain words. */
  onlyReal: (text: string) => string;
}

export function makeSources(given: NoteMeta[], all: NoteMeta[], from: NotePath): Sources {
  const known = makeResolver(given);
  const everywhere = makeResolver(all);
  const paths = new Set(given.map(({ path }) => path));
  const find = (written: unknown): NotePath | null => {
    if (typeof written !== 'string') return null;
    const name = written.replace(/^\[\[|\]\]$/g, '').trim();
    return paths.has(name) ? name : known(name);
  };
  return {
    find,
    links: (written) => {
      const found = (Array.isArray(written) ? written : [written]).map(find).filter((path) => path !== null);
      return [...new Set(found)].slice(0, 4).map((path) => `[[${linkName(path, from, everywhere)}]]`).join(', ');
    },
    onlyReal: (text) => {
      let result = '';
      let last = 0;
      for (const link of findLinks(maskCode(text))) {
        if (link.kind !== 'wiki' || everywhere(link.target, from)) continue;
        const begin = text.lastIndexOf('[[', link.start) - Number(link.embed);
        const end = text.indexOf(']]', link.end) + 2;
        result += text.slice(last, begin) + (link.alias ?? link.target);
        last = end;
      }
      return result + text.slice(last);
    },
  };
}
