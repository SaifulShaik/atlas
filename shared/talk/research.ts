/** Looking something up on the open web, with the pages it comes from. */

export interface Source {
  title: string;
  url: string;
}
export interface Report {
  title: string;
  /** Markdown, without the sources. */
  text: string;
  sources: Source[];
}

const TOPIC = String.raw`(?:on |about |into |for (?=me\b)me |the (?:topic|question) (?:of )?)*(.{3,})`;
const ASKS = [
  new RegExp(String.raw`^(?:can you |could you |please |i want you to |i need you to )*(?:do |run |make )?(?:some |a (?:bit of |little |quick |deep )?|deep )?research (?!paper\b|note\b|that\b|it\b)${TOPIC}$`, 'i'),
  new RegExp(String.raw`^(?:can you |could you |please )*(?:do a |take a )?deep dive (?:on |into |about )${TOPIC}$`, 'i'),
  new RegExp(String.raw`^(?:can you |could you |please )*(?:write|make|give) (?:me )?(?:a |an )?(?:short |full |detailed )?(?:research )?(?:report|briefing) (?:on |about )${TOPIC}$`, 'i'),
  new RegExp(String.raw`^(?:can you |could you |please )*(?:look into|find out(?: everything)? about|compare) ${TOPIC},? (?:with|and (?:give|show|tell) me(?: the)?|and (?:cite|list|keep)(?: the| your)?) sources$`, 'i'),
];
/** "Research it tomorrow" is a task, and research about their own notes is for Claude. */
const NOT = /\b(?:tomorrow|tonight|next week|later|my notes?|my (?:tasks?|calendar|spending|expenses|training))\b/i;

/** What somebody wants to have looked up, or null. */
export function readResearch(said: string): string | null {
  const words = said.trim().replace(/[.!?]+$/, '');
  if (words.length > 600 || NOT.test(words)) return null;
  for (const ask of ASKS) {
    const topic = ask.exec(words)?.[1];
    if (topic) return topic;
  }
  return null;
}

/** One way to write an address, so that the same page counts once. */
export function plainUrl(url: string): string | null {
  try {
    const { protocol, hostname, pathname, search, username } = new URL(url);
    if (!/^https?:$/.test(protocol) || username || !hostname.includes('.')) return null;
    const query = new URLSearchParams(search);
    for (const name of [...query.keys()]) if (/^utm_|^(?:fbclid|gclid|at_\w+|ref)$/i.test(name)) query.delete(name);
    return `https://${hostname.replace(/^www\./, '')}${pathname.replace(/\/$/, '')}${query.size ? `?${query}` : ''}`;
  } catch {
    return null;
  }
}

const plain = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}[\]<>|]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const MOST_TEXT = 16_000;

/**
 * The report as Claude gives it, checked. Only pages that Claude really had before it count as sources: an address it
 * makes up would look just as good. `seen` has them the way plainUrl() writes them.
 */
export function readReport(value: Record<string, unknown>, seen: ReadonlySet<string>): Report | null {
  const title = plain(value.title, 80).replace(/[\\/:*?"#^]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isSeen = (url: string): boolean => {
    const found = plainUrl(url);
    return found !== null && seen.has(found);
  };
  const text = (typeof value.report === 'string' ? value.report : '')
    .slice(0, MOST_TEXT)
    .replace(/[\p{Cf}]+/gu, '')
    .replace(/<[^>\n]{0,500}>/g, '')
    // A picture would be loaded from wherever a page wants.
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\(([^)\s]*)[^)\n]*\)/g, (_, words: string, url: string) => (isSeen(url) ? `[${words}](${url})` : words))
    .replace(/\[\[|\]\]/g, '')
    // Lines that Atlas would read as its own, such as a task or the head of a note.
    .replace(/^(\s*[-*] )\[[ xX]\] /gm, '$1')
    .replace(/^---+\s*$/gm, '')
    .replace(/^# (?=\S)/gm, '## ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const sources: Source[] = [];
  for (const one of Array.isArray(value.sources) ? (value.sources as Record<string, unknown>[]) : []) {
    const url = typeof one?.url === 'string' && one.url.length < 1000 && !/[\s()<>]/.test(one.url) ? one.url : '';
    if (!url || !isSeen(url) || sources.some((other) => plainUrl(other.url) === plainUrl(url))) continue;
    sources.push({ title: plain(one.title, 120) || new URL(url).hostname, url });
    if (sources.length === 15) break;
  }
  return title && text ? { title, text, sources } : null;
}

/** The note that comes of it. */
export const reportNote = ({ text, sources }: Report, day: string): string =>
  `${text}\n\n## Sources\n\n${sources.length ? sources.map(({ title, url }, i) => `${i + 1}. [${title}](${url})`).join('\n') : 'None that could be checked. Take this with care.'}\n\nLooked up on ${day}.`;
