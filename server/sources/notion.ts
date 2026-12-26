import { asObject, asText, dataOf, plainOutput, toolName, type Connector, type Item } from './connector.ts';
import type { Call } from './gate.ts';

const SERVER = 'claude.ai Notion';
const LISTS = ['recent', 'private', 'shared', 'favorites'];
const LIMIT = 100;
const MAX_LISTS = 20;

/** A page of Notion by its address. The last 32 signs are its id, whatever its title is. */
export function pageId(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !/(?:^|\.)notion\.(?:so|com|site)$/.test(url.hostname)) return null;
  return /([0-9a-f]{32})$/i.exec(url.pathname.replaceAll('-', ''))?.[1]?.toLowerCase() ?? null;
}

/** The pages somebody opened lately or has in the sidebar, and the pages below those. Databases are left out. */
export function notionConnector(later: Item[] = []): Connector {
  const list = toolName(SERVER, 'notion-list-pages');
  const read = toolName(SERVER, 'notion-fetch');
  const found = new Map<string, Item>();
  let others = 0;
  let lists = LISTS.length;
  const listCall = (source: string, cursor?: string): Call => ({ tool: list, input: { source, limit: LIMIT, ...(cursor ? { cursor } : {}) } });
  const add = (address: string, title: string): Item | null => {
    const id = pageId(address);
    if (!id) return null;
    // The plain address of its id, so that nothing from outside gets into a call or a note.
    const item = found.get(id) ?? { id, title: title.trim(), url: `https://www.notion.so/${id}`, changed: null };
    found.set(id, item);
    return item;
  };

  // Found below another page last time, and not read yet.
  for (const { url, title } of later) add(url, title);

  return {
    id: 'notion',
    name: 'Notion',
    server: SERVER,
    list,
    read,
    first: LISTS.map((source) => listCall(source)),
    take: ({ input }, output) => {
      const data = dataOf(output);
      const results = Array.isArray(data.results) ? data.results.map(asObject) : [];
      for (const { type, url, title } of results) {
        if (type === 'page') add(asText(url), asText(title));
        else others++;
      }
      const next = asText(data.nextCursor);
      return next && results.length > 0 && lists++ < MAX_LISTS ? [listCall(String(input.source), next)] : [];
    },
    items: () => [...found.values()],
    skipped: () => others,
    readCall: ({ id }) => {
      const item = found.get(id);
      if (!item) throw new Error('Not in the list');
      return { tool: read, input: { id: item.url } };
    },
    textOf: (output) => {
      const data = dataOf(output);
      const text = asText(data.text) || plainOutput(output);
      // Only what stands in the page itself. The lines above it name the pages it lies in.
      const content = /<content>([\s\S]*)<\/content>/.exec(text)?.[1] ?? '';
      const below = [...content.matchAll(/<page\s[^>]*?url="([^"]+)"[^>]*>([^<]*)<\/page>/g)].flatMap(([, url, title]) => {
        const known = found.has(pageId(url!) ?? '');
        const item = add(url!, title!);
        return item && !known ? [item] : [];
      });
      return { text, below };
    },
  };
}
