import type { SourceId } from '../../shared/types.ts';
import type { Call } from './gate.ts';

/** One page or file of a source, as its list gives it. */
export interface Item {
  id: string;
  title: string;
  url: string;
  /** When it was last changed, if the source says so. */
  changed: string | null;
}

/** What Atlas knows about one source. All calls to it are written here, never by Claude. */
export interface Connector {
  id: SourceId;
  /** For people. */
  name: string;
  /** What Claude Code calls the connector in its list. */
  server: string;
  /** The only two tools of it that are ever used, and never both in one run. */
  list: string;
  read: string;
  /** The first calls that list what there is. */
  first: Call[];
  /** Takes one part of the list. Returns the call for the next part. */
  take: (call: Call, output: unknown) => Call[];
  /** Everything that was listed and may be read. */
  items: () => Item[];
  /** Things that were listed but have no text to read, such as pictures. */
  skipped: () => number;
  readCall: (item: Item) => Call;
  /** The text of a page, and pages below it. */
  textOf: (output: unknown) => { text: string; below: Item[] };
}

/** Names of tools as Claude Code writes them: everything but letters, digits, "-" and "_" becomes "_". */
export const toolName = (server: string, tool: string): string => `mcp__${server.replace(/[^\w-]/g, '_')}__${tool}`;

type Loose = Record<string, unknown>;
export const asObject = (value: unknown): Loose => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : {});
export const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The text of an answer. It comes as text or as a list of blocks. */
export function plainOutput(output: unknown): string {
  if (typeof output === 'string') return output;
  const blocks = Array.isArray(output) ? output : asObject(output).content;
  if (Array.isArray(blocks)) return blocks.map((block) => asText(asObject(block).text)).join('\n');
  return JSON.stringify(output ?? '');
}

/** The data in an answer, or an empty object. */
export function dataOf(output: unknown): Loose {
  try {
    return asObject(JSON.parse(plainOutput(output)));
  } catch {
    return {};
  }
}
